import type { Express, Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../../../db";
import { storage } from "../../../storage/index";
import { requireAuth } from "../../../middleware/middleware";
import { onboardingProgress } from "../entities/onboarding-progress";
import { onboardingProgressInputSchema } from "../onboarding-contract";
import {
  buildOnboardingScenario,
  ONBOARDING_TOUR_KEY,
  ONBOARDING_TOUR_VERSION,
} from "../onboarding-catalog";

async function loadScenario(userId: string) {
  const user = await storage.users.getUser(userId);
  if (!user) return null;
  const role = user.roleId ? await storage.roles.getRole(user.roleId) : undefined;
  return {
    scenario: buildOnboardingScenario(role?.name ?? null, role?.permissions),
  };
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
          eq(onboardingProgress.version, ONBOARDING_TOUR_VERSION),
        ))
        .limit(1);

      const validStepId = progress?.currentStepId
        && loaded.scenario.steps.some((step) => step.id === progress.currentStepId)
        ? progress.currentStepId
        : null;

      res.json({
        scenario: loaded.scenario,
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
        || parsed.data.version !== ONBOARDING_TOUR_VERSION
      ) {
        return res.status(409).json({ message: "Сценарий обучения обновился. Перезагрузите страницу." });
      }

      const loaded = await loadScenario(userId);
      if (!loaded) return res.status(404).json({ message: "Пользователь не найден" });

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
            eq(onboardingProgress.version, ONBOARDING_TOUR_VERSION),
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
          eq(onboardingProgress.version, ONBOARDING_TOUR_VERSION),
        ))
        .limit(1);
      const now = new Date().toISOString();
      const startsNewAttempt = status === "in_progress" && existing?.status !== "in_progress";
      const values = {
        userId,
        tourKey: ONBOARDING_TOUR_KEY,
        version: ONBOARDING_TOUR_VERSION,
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
}
