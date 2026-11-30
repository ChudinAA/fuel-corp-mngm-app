import type { Express, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAuth, requirePermission } from "../../../middleware/middleware";
import { storage } from "../../../storage/index";
import { activityHeartbeatSchema, activityRangeSchema } from "../activity-contract";
import {
  closeActivityClient,
  getActivityRoles,
  getActivityUsers,
  getUserActivityReport,
  recordActivityHeartbeat,
} from "../services/activity-service";
import { buildActivityCsv } from "../services/activity-export";
import { auditActivityReportAccess } from "../services/activity-audit";

function activityErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const code = "code" in error ? error.code : undefined;
    if (typeof code === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(code)) return code;
    const name = "name" in error ? error.name : undefined;
    if (typeof name === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(name)) return name;
  }
  return "unknown";
}

function respondWithActivityError(
  res: Response,
  operation: string,
  message: string,
  error: unknown,
) {
  const requestId = randomUUID();
  console.error("[Activity] request failed", {
    requestId,
    operation,
    errorCode: activityErrorCode(error),
  });
  res.setHeader("X-Request-Id", requestId);
  return res.status(500).json({ message, requestId });
}

function readRange(req: Request, res: Response) {
  const parsed = activityRangeSchema.safeParse({
    from: req.query.from,
    to: req.query.to,
    timeZone: req.query.timeZone,
  });
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Некорректный период" });
    return null;
  }
  return parsed.data;
}

function readRoleIds(req: Request, res: Response): string[] | null {
  const raw = req.query.roleId;
  if (raw === undefined) return [];
  const parsed = z.union([
    z.string().uuid().transform((value) => [value]),
    z.array(z.string().uuid()),
  ]).safeParse(raw);
  if (!parsed.success) {
    res.status(400).json({ message: "Некорректный фильтр ролей" });
    return null;
  }
  return [...new Set(parsed.data)].sort();
}

async function requireActiveUser(userId: string, res: Response) {
  const user = await storage.users.getUser(userId);
  if (!user || !user.isActive) {
    res.status(403).json({ message: "Аккаунт не активен" });
    return false;
  }
  return true;
}

export function registerActivityRoutes(app: Express): void {
  app.post("/api/activity/heartbeat", requireAuth, async (req, res) => {
    const userId = req.session.userId;
    if (!userId) return res.status(401).json({ message: "Необходима авторизация" });
    if (!await requireActiveUser(userId, res)) return;
    const parsed = activityHeartbeatSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Некорректный идентификатор клиента" });
    try {
      await recordActivityHeartbeat(userId, parsed.data.clientId);
      res.status(204).end();
    } catch (error) {
      respondWithActivityError(res, "heartbeat", "Не удалось сохранить активность", error);
    }
  });

  app.post("/api/activity/close", requireAuth, async (req, res) => {
    const userId = req.session.userId;
    if (!userId) return res.status(401).json({ message: "Необходима авторизация" });
    const parsed = activityHeartbeatSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Некорректный идентификатор клиента" });
    try {
      await closeActivityClient(userId, parsed.data.clientId);
      res.status(204).end();
    } catch (error) {
      respondWithActivityError(res, "close", "Не удалось завершить интервал активности", error);
    }
  });

  app.get("/api/activity/me", requireAuth, async (req, res) => {
    const userId = req.session.userId;
    if (!userId) return res.status(401).json({ message: "Необходима авторизация" });
    const range = readRange(req, res);
    if (!range) return;
    try {
      res.json(await getUserActivityReport(userId, range.from, range.to, range.timeZone));
    } catch (error) {
      respondWithActivityError(res, "personal_report", "Не удалось загрузить отчёт активности", error);
    }
  });

  app.get("/api/activity/users", requireAuth, requirePermission("activity", "view"), async (req, res) => {
    const range = readRange(req, res);
    if (!range) return;
    const roleIds = readRoleIds(req, res);
    if (!roleIds) return;
    try {
      await auditActivityReportAccess(req, {
        scope: "team_summary",
        from: range.from,
        to: range.to,
        timeZone: range.timeZone,
        roleIds,
      });
      res.json(await getActivityUsers(range.from, range.to, range.timeZone, roleIds));
    } catch (error) {
      respondWithActivityError(res, "team_summary", "Не удалось загрузить сводку активности", error);
    }
  });

  app.get("/api/activity/roles", requireAuth, requirePermission("activity", "view"), async (req, res) => {
    try {
      res.json(await getActivityRoles());
    } catch (error) {
      respondWithActivityError(res, "roles", "Не удалось загрузить список ролей", error);
    }
  });

  app.get("/api/activity/users/export", requireAuth, requirePermission("activity", "view"), async (req, res) => {
    const range = readRange(req, res);
    if (!range) return;
    const roleIds = readRoleIds(req, res);
    if (!roleIds) return;
    try {
      await auditActivityReportAccess(req, {
        scope: "team_export",
        from: range.from,
        to: range.to,
        timeZone: range.timeZone,
        roleIds,
      });
      const users = await getActivityUsers(range.from, range.to, range.timeZone, roleIds);
      const csv = buildActivityCsv(users, range.from, range.to, range.timeZone);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="activity_${range.from}_${range.to}.csv"`,
      );
      res.send(csv);
    } catch (error) {
      respondWithActivityError(res, "team_export", "Не удалось выгрузить отчёт активности", error);
    }
  });

  app.get("/api/activity/users/:id", requireAuth, requirePermission("activity", "view"), async (req, res) => {
    const range = readRange(req, res);
    if (!range) return;
    try {
      const target = await storage.users.getUser(req.params.id);
      if (!target || target.deletedAt) return res.status(404).json({ message: "Пользователь не найден" });
      await auditActivityReportAccess(req, {
        scope: "user_detail",
        from: range.from,
        to: range.to,
        timeZone: range.timeZone,
        targetUserId: target.id,
      });
      const report = await getUserActivityReport(target.id, range.from, range.to, range.timeZone);
      res.json({
        ...report,
        firstName: target.firstName,
        lastName: target.lastName,
      });
    } catch (error) {
      respondWithActivityError(res, "user_detail", "Не удалось загрузить отчёт активности", error);
    }
  });
}
