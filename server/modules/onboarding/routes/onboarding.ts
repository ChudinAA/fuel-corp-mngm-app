import type { Express, Request, Response } from "express";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db } from "../../../db";
import { storage } from "../../../storage/index";
import { requireAuth, requirePermission } from "../../../middleware/middleware";
import { onboardingProgress } from "../entities/onboarding-progress";
import { onboardingScenarios } from "../entities/onboarding-scenario";
import { users } from "../../users/entities/users";
import {
  onboardingProgressInputSchema,
  onboardingScenarioInputSchema,
} from "../onboarding-contract";
import {
  buildOnboardingScenario,
  getOnboardingStepCatalogError,
  ONBOARDING_EDITOR_PERMISSIONS,
  ONBOARDING_EDITOR_TARGETS,
  ONBOARDING_TOUR_KEY,
} from "../onboarding-catalog";
import { roleHasPermission } from "@shared/planning-permissions";

async function loadScenarioForRole(role: Awaited<ReturnType<typeof storage.roles.getRole>>) {
  const [customScenario] = role?.id
    ? await db.select().from(onboardingScenarios).where(eq(onboardingScenarios.roleId, role.id)).limit(1)
    : [];
  const permissions = role?.permissions ?? [];
  const accessSignature = createHash("sha256")
    .update(JSON.stringify({
      roleId: role?.id ?? null,
      permissionsRevision: role?.permissionsRevision ?? 0,
      permissions: [...permissions].sort(),
    }))
    .digest("hex");
  const generated = buildOnboardingScenario(role?.name ?? null, permissions);
  const scenario = customScenario
    ? {
        ...generated,
        version: customScenario.version,
        title: customScenario.title,
        intro: customScenario.intro,
        steps: customScenario.steps.filter((step) =>
          role?.name === "Админ"
            || role?.name === "Ген.дир"
            || (step.requiredPermissions?.length
              ? step.requiredPermissions.some((permission) => roleHasPermission(permissions, permission))
              : !step.requiredPermission || roleHasPermission(permissions, step.requiredPermission)),
        ),
      }
    : generated;
  return {
    scenario,
    accessSignature,
  };
}

async function loadScenario(userId: string) {
  const user = await storage.users.getUser(userId);
  if (!user) return null;
  const role = user.roleId ? await storage.roles.getRole(user.roleId) : undefined;
  return loadScenarioForRole(role);
}

export function registerOnboardingRoutes(app: Express): void {
  app.get("/api/onboarding", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ message: "Необходима авторизация" });

      const loaded = await loadScenario(userId);
      if (!loaded) return res.status(404).json({ message: "Пользователь не найден" });

      const [progress] = await db
        .select()
        .from(onboardingProgress)
        .where(and(
          eq(onboardingProgress.userId, userId),
          eq(onboardingProgress.tourKey, ONBOARDING_TOUR_KEY),
          eq(onboardingProgress.version, loaded.scenario.version),
          eq(onboardingProgress.accessSignature, loaded.accessSignature),
        ))
        .limit(1);

      const validStepId = progress?.currentStepId
        && loaded.scenario.steps.some((step) => step.id === progress.currentStepId)
        ? progress.currentStepId
        : null;

      res.json({
        scenario: loaded.scenario,
        accessSignature: loaded.accessSignature,
        progress: progress ? { ...progress, currentStepId: validStepId } : null,
        shouldAutoStart: !progress || progress.status === "in_progress",
      });
    } catch {
      res.status(500).json({ message: "Не удалось загрузить обучение" });
    }
  });

  app.put("/api/onboarding/progress", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ message: "Необходима авторизация" });

      const parsed = onboardingProgressInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Некорректный прогресс обучения" });
      }
      if (
        parsed.data.tourKey !== ONBOARDING_TOUR_KEY
      ) {
        return res.status(409).json({ message: "Сценарий обучения обновился. Перезагрузите страницу." });
      }

      const loaded = await loadScenario(userId);
      if (!loaded) return res.status(404).json({ message: "Пользователь не найден" });
      if (
        parsed.data.version !== loaded.scenario.version
        || parsed.data.accessSignature !== loaded.accessSignature
      ) {
        return res.status(409).json({ message: "Права роли или сценарий обучения изменились. Перезагрузите страницу." });
      }

      const { currentStepId, status } = parsed.data;
      const isKnownStep = currentStepId === null
        || loaded.scenario.steps.some((step) => step.id === currentStepId);
      if (!isKnownStep || (status === "in_progress" && currentStepId === null)) {
        return res.status(400).json({ message: "Шаг обучения недоступен для вашей роли" });
      }

      if (status === "completed") {
        const lastStepId = loaded.scenario.steps.at(-1)?.id;
        const [currentProgress] = await db
          .select()
          .from(onboardingProgress)
          .where(and(
            eq(onboardingProgress.userId, userId),
            eq(onboardingProgress.tourKey, ONBOARDING_TOUR_KEY),
            eq(onboardingProgress.version, loaded.scenario.version),
            eq(onboardingProgress.accessSignature, loaded.accessSignature),
          ))
          .limit(1);
        if (
          currentStepId !== lastStepId
          || currentProgress?.status !== "in_progress"
          || currentProgress.currentStepId !== lastStepId
        ) {
          return res.status(409).json({ message: "Сначала пройдите все шаги обучения" });
        }
      }

      const [existing] = await db
        .select()
        .from(onboardingProgress)
        .where(and(
          eq(onboardingProgress.userId, userId),
          eq(onboardingProgress.tourKey, ONBOARDING_TOUR_KEY),
          eq(onboardingProgress.version, loaded.scenario.version),
          eq(onboardingProgress.accessSignature, loaded.accessSignature),
        ))
        .limit(1);
      const now = new Date().toISOString();
      const startsNewAttempt = status === "in_progress" && existing?.status !== "in_progress";
      const values = {
        userId,
        tourKey: ONBOARDING_TOUR_KEY,
        version: loaded.scenario.version,
        accessSignature: loaded.accessSignature,
        status,
        currentStepId,
        startedAt: startsNewAttempt ? now : existing?.startedAt ?? now,
        completedAt: status === "completed" ? now : existing?.completedAt ?? null,
        skippedAt: status === "skipped" ? now : existing?.skippedAt ?? null,
        updatedAt: now,
      };

      const [saved] = await db
        .insert(onboardingProgress)
        .values(values)
        .onConflictDoUpdate({
          target: [
            onboardingProgress.userId,
            onboardingProgress.tourKey,
            onboardingProgress.version,
            onboardingProgress.accessSignature,
          ],
          set: {
            status: values.status,
            currentStepId: values.currentStepId,
            startedAt: values.startedAt,
            completedAt: values.completedAt,
            skippedAt: values.skippedAt,
            updatedAt: values.updatedAt,
          },
        })
        .returning();

      res.json(saved);
    } catch {
      res.status(500).json({ message: "Не удалось сохранить прогресс обучения" });
    }
  });

  app.get(
    "/api/admin/onboarding/progress",
    requirePermission("admin", "view"),
    async (req, res) => {
      try {
        const viewerId = req.session.userId;
        if (!viewerId) return res.status(401).json({ message: "Необходима авторизация" });
        const viewer = await storage.users.getUser(viewerId);
        if (!viewer?.roleId) return res.status(403).json({ message: "Нет назначенной роли" });
        const viewerRole = await storage.roles.getRole(viewer.roleId);
        if (!viewerRole) return res.status(403).json({ message: "Роль не найдена" });

        const canViewAllRoles = viewerRole.name === "Админ" || viewerRole.name === "Ген.дир";
        const staff = await db.select({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          roleId: users.roleId,
        }).from(users).where(and(
          isNull(users.deletedAt),
          eq(users.isActive, true),
          ...(canViewAllRoles ? [] : [eq(users.roleId, viewerRole.id)]),
        ));
        if (!staff.length) return res.json([]);

        const roles = await storage.roles.getAllRoles();
        const rolesById = new Map(roles.map((role) => [role.id, role]));
        const scenariosByRole = new Map<string, Awaited<ReturnType<typeof loadScenarioForRole>>>();
        for (const roleId of new Set(staff.map((user) => user.roleId).filter((id): id is string => Boolean(id)))) {
          const role = rolesById.get(roleId);
          if (role) scenariosByRole.set(roleId, await loadScenarioForRole(role));
        }

        const currentVersions = new Map<string, { version: number; accessSignature: string }>();
        for (const user of staff) {
          if (!user.roleId) continue;
          const loaded = scenariosByRole.get(user.roleId);
          if (loaded) currentVersions.set(user.id, {
            version: loaded.scenario.version,
            accessSignature: loaded.accessSignature,
          });
        }
        const progressRows = await db.select().from(onboardingProgress).where(and(
          eq(onboardingProgress.tourKey, ONBOARDING_TOUR_KEY),
          inArray(onboardingProgress.userId, staff.map((user) => user.id)),
        ));
        const progressByUser = new Map<string, typeof progressRows[number]>();
        for (const row of progressRows) {
          const current = currentVersions.get(row.userId);
          if (
            current
            && row.version === current.version
            && row.accessSignature === current.accessSignature
          ) {
            progressByUser.set(row.userId, row);
          }
        }

        res.json(staff.map((user) => {
          const role = user.roleId ? rolesById.get(user.roleId) : undefined;
          const current = currentVersions.get(user.id);
          const progress = progressByUser.get(user.id);
          return {
            userId: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            roleName: role?.name ?? "Без роли",
            version: current?.version ?? null,
            status: progress?.status ?? "not_started",
            completedAt: progress?.completedAt ?? null,
            updatedAt: progress?.updatedAt ?? null,
          };
        }).sort((a, b) =>
          a.lastName.localeCompare(b.lastName, "ru")
          || a.firstName.localeCompare(b.firstName, "ru"),
        ));
      } catch {
        res.status(500).json({ message: "Не удалось загрузить сводку обучения" });
      }
    },
  );

  app.get(
    "/api/admin/onboarding/scenarios",
    requirePermission("admin", "view"),
    async (_req, res) => {
      try {
        const roles = await storage.roles.getAllRoles();
        const saved = await db.select().from(onboardingScenarios);
        const savedByRole = new Map(saved.map((item) => [item.roleId, item]));
        res.json(roles.map((role) => {
          const custom = savedByRole.get(role.id);
          const fallback = buildOnboardingScenario(role.name, role.permissions);
          return {
            roleId: role.id,
            roleName: role.name,
            version: custom?.version ?? fallback.version,
            title: custom?.title ?? fallback.title,
            intro: custom?.intro ?? fallback.intro,
            steps: custom?.steps ?? fallback.steps,
            rolePermissions: role.permissions ?? [],
            isCustomized: Boolean(custom),
          };
        }));
      } catch {
        res.status(500).json({ message: "Не удалось загрузить сценарии обучения" });
      }
    },
  );

  app.get(
    "/api/admin/onboarding/editor-catalog",
    requirePermission("admin", "view"),
    (_req, res) => {
      res.json({
        targets: ONBOARDING_EDITOR_TARGETS,
        permissions: ONBOARDING_EDITOR_PERMISSIONS,
      });
    },
  );

  app.put(
    "/api/admin/onboarding/scenarios/:roleId",
    requirePermission("admin", "edit"),
    async (req, res) => {
      const parsed = onboardingScenarioInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: parsed.error.issues[0]?.message ?? "Некорректный сценарий обучения",
        });
      }
      const invalidStep = parsed.data.steps.find((step) => getOnboardingStepCatalogError(step));
      if (invalidStep) {
        return res.status(400).json({
          message: getOnboardingStepCatalogError(invalidStep) ?? "Некорректная цель обучения",
        });
      }
      try {
        const role = await storage.roles.getRole(req.params.roleId);
        if (!role) return res.status(404).json({ message: "Роль не найдена" });
        const [existing] = await db.select().from(onboardingScenarios)
          .where(eq(onboardingScenarios.roleId, role.id))
          .limit(1);
        const [saved] = await db.insert(onboardingScenarios).values({
          roleId: role.id,
          title: parsed.data.title,
          intro: parsed.data.intro,
          steps: parsed.data.steps,
          version: (existing?.version ?? 0) + 1,
          updatedAt: new Date().toISOString(),
        }).onConflictDoUpdate({
          target: onboardingScenarios.roleId,
          set: {
            title: parsed.data.title,
            intro: parsed.data.intro,
            steps: parsed.data.steps,
            version: (existing?.version ?? 0) + 1,
            updatedAt: new Date().toISOString(),
          },
        }).returning();
        res.json(saved);
      } catch {
        res.status(500).json({ message: "Не удалось сохранить сценарий обучения" });
      }
    },
  );

  app.delete(
    "/api/admin/onboarding/scenarios/:roleId",
    requirePermission("admin", "edit"),
    async (req, res) => {
      try {
        await db.delete(onboardingScenarios).where(eq(onboardingScenarios.roleId, req.params.roleId));
        res.json({ success: true });
      } catch {
        res.status(500).json({ message: "Не удалось восстановить стандартный сценарий" });
      }
    },
  );
}
