import type { Express, Request, Response } from "express";
import { requireAuth, requirePermission } from "../../../middleware/middleware";
import { storage } from "../../../storage/index";
import { activityHeartbeatSchema, activityRangeSchema } from "../activity-contract";
import {
  closeActivityClient,
  getActivityUsers,
  getUserActivityReport,
  recordActivityHeartbeat,
} from "../services/activity-service";

function readRange(req: Request, res: Response) {
  const parsed = activityRangeSchema.safeParse({
    from: req.query.from,
    to: req.query.to,
  });
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Некорректный период" });
    return null;
  }
  return parsed.data;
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
      res.json(await getUserActivityReport(userId, range.from, range.to));
    } catch {
      res.status(500).json({ message: "Не удалось загрузить отчёт активности" });
    }
  });

  app.get("/api/activity/users", requireAuth, requirePermission("activity", "view"), async (req, res) => {
    const range = readRange(req, res);
    if (!range) return;
    try {
      res.json(await getActivityUsers(range.from, range.to));
    } catch {
      res.status(500).json({ message: "Не удалось загрузить сводку активности" });
    }
  });

  app.get("/api/activity/users/:id", requireAuth, requirePermission("activity", "view"), async (req, res) => {
    const range = readRange(req, res);
    if (!range) return;
    try {
      const target = await storage.users.getUser(req.params.id);
      if (!target || target.deletedAt) return res.status(404).json({ message: "Пользователь не найден" });
      const report = await getUserActivityReport(target.id, range.from, range.to);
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
