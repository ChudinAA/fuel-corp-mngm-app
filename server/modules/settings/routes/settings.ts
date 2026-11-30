import type { Express } from "express";
import { storage } from "../../../storage/index";
import { requireAuth, requirePermission } from "../../../middleware/middleware";
import {
  activityRetentionUpdateSchema,
  parseActivityRetentionPolicy,
} from "../../activity/services/activity-retention";

const BENEFICIARY_KEY = "beneficiary_name";
const ACTIVITY_RETENTION_POLICY_KEY = "activity_retention_policy";
const ACTIVITY_RETENTION_LAST_RUN_KEY = "activity_retention_last_run";

export function registerSettingsRoutes(app: Express) {
  app.get("/api/settings/beneficiary", requireAuth, async (req, res) => {
    const name = await storage.settings.get(BENEFICIARY_KEY);
    res.json({ name: name ?? "" });
  });

  app.put("/api/settings/beneficiary", requireAuth, async (req, res) => {
    const { name } = req.body as { name?: string };
    if (typeof name !== "string") {
      return res.status(400).json({ message: "name обязателен" });
    }
    await storage.settings.set(BENEFICIARY_KEY, name.trim());
    res.json({ name: name.trim() });
  });

  app.get(
    "/api/settings/activity-retention",
    requireAuth,
    requirePermission("settings", "view"),
    async (_req, res) => {
      const [policyValue, lastRunValue] = await Promise.all([
        storage.settings.get(ACTIVITY_RETENTION_POLICY_KEY),
        storage.settings.get(ACTIVITY_RETENTION_LAST_RUN_KEY),
      ]);
      let lastRun = null;
      if (lastRunValue) {
        try {
          const parsed = JSON.parse(lastRunValue);
          if (
            typeof parsed?.at === "string" &&
            Number.isInteger(parsed?.deletedCount) &&
            parsed.deletedCount >= 0
          ) {
            lastRun = { at: parsed.at, deletedCount: parsed.deletedCount };
          }
        } catch {
          // Ignore invalid operational metadata; no activity details are stored here.
        }
      }
      res.json({
        ...parseActivityRetentionPolicy(policyValue),
        lastRun,
      });
    },
  );

  app.put(
    "/api/settings/activity-retention",
    requireAuth,
    requirePermission("settings", "edit"),
    async (req, res) => {
      const parsed = activityRetentionUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: parsed.error.issues[0]?.message ?? "Некорректные настройки хранения",
        });
      }
      await storage.settings.set(ACTIVITY_RETENTION_POLICY_KEY, JSON.stringify(parsed.data));
      res.json(parsed.data);
    },
  );
}
