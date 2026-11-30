import type { Express, Request, Response } from "express";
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
    } catch {
      res.status(500).json({ message: "Не удалось сохранить активность" });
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
    } catch {
      res.status(500).json({ message: "Не удалось завершить интервал активности" });
    }
  });

  app.get("/api/activity/me", requireAuth, async (req, res) => {
    const userId = req.session.userId;
    if (!userId) return res.status(401).json({ message: "Необходима авторизация" });
    const range = readRange(req, res);
    if (!range) return;
    try {
      res.json(await getUserActivityReport(userId, range.from, range.to, range.timeZone));
    } catch {
      res.status(500).json({ message: "Не удалось загрузить отчёт активности" });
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
    } catch {
      res.status(500).json({ message: "Не удалось загрузить сводку активности" });
    }
  });

  app.get("/api/activity/roles", requireAuth, requirePermission("activity", "view"), async (req, res) => {
    try {
      res.json(await getActivityRoles());
    } catch {
      res.status(500).json({ message: "Не удалось загрузить список ролей" });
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
    } catch {
      res.status(500).json({ message: "Не удалось выгрузить отчёт активности" });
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
    } catch {
      res.status(500).json({ message: "Не удалось загрузить отчёт активности" });
    }
  });
}
