import { and, asc, inArray, isNotNull, lt } from "drizzle-orm";
import { db } from "../../../db";
import { storage } from "../../../storage";
import { userActivityIntervals } from "../entities/activity-interval";
import { closeExpiredActivityIntervals } from "./activity-service";
import {
  activityRetentionCutoff,
  activityRetentionLimits,
  parseActivityRetentionPolicy,
} from "./activity-retention";

const ACTIVITY_RETENTION_POLICY_KEY = "activity_retention_policy";
const ACTIVITY_RETENTION_LAST_RUN_KEY = "activity_retention_last_run";

export async function deleteExpiredClosedActivityIntervals(
  retentionDays: number,
  now = new Date(),
): Promise<number> {
  const cutoff = activityRetentionCutoff(now, retentionDays);
  const candidates = await db.select({ id: userActivityIntervals.id })
    .from(userActivityIntervals)
    .where(and(
      isNotNull(userActivityIntervals.endedAt),
      lt(userActivityIntervals.endedAt, cutoff),
    ))
    .orderBy(asc(userActivityIntervals.endedAt), asc(userActivityIntervals.id))
    .limit(activityRetentionLimits.batchSize);

  if (candidates.length === 0) return 0;

  const deleted = await db.delete(userActivityIntervals)
    .where(and(
      inArray(userActivityIntervals.id, candidates.map(({ id }) => id)),
      isNotNull(userActivityIntervals.endedAt),
      lt(userActivityIntervals.endedAt, cutoff),
    ))
    .returning({ id: userActivityIntervals.id });
  return deleted.length;
}

export async function runActivityRetentionCleanup(now = new Date()): Promise<number> {
  const policy = parseActivityRetentionPolicy(
    await storage.settings.get(ACTIVITY_RETENTION_POLICY_KEY),
  );
  if (!policy.enabled || policy.retentionDays === null) return 0;

  const deletedCount = await deleteExpiredClosedActivityIntervals(policy.retentionDays, now);
  if (deletedCount === 0) return 0;

  const lastRun = { at: now.toISOString(), deletedCount };
  console.info(`[Activity] Retention cleanup removed ${deletedCount} closed intervals.`);
  await storage.settings.set(ACTIVITY_RETENTION_LAST_RUN_KEY, JSON.stringify(lastRun));
  return deletedCount;
}

export class ActivityMaintenanceWorker {
  private static timer: NodeJS.Timeout | null = null;

  static start(intervalMs = 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void closeExpiredActivityIntervals().catch(() => {
        console.error("[Activity] Could not close expired activity intervals.");
      });
      void runActivityRetentionCleanup().catch(() => {
        console.error("[Activity] Could not run activity retention cleanup.");
      });
    }, intervalMs);
    this.timer.unref();
  }
}
