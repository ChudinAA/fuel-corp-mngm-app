import { and, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../../db";
import { users } from "../../users/entities/users";
import { userActivityIntervals } from "../entities/activity-interval";
import { activityLimits } from "../activity-contract";

const IDLE_TIMEOUT_MS = activityLimits.idleTimeoutSeconds * 1000;

export async function recordActivityHeartbeat(userId: string, clientId: string): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  const lockKey = `${userId}:${clientId}`;

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
    const [openInterval] = await tx.select()
      .from(userActivityIntervals)
      .where(and(
        eq(userActivityIntervals.userId, userId),
        eq(userActivityIntervals.clientId, clientId),
        isNull(userActivityIntervals.endedAt),
      ))
      .limit(1);

    if (openInterval) {
      const lastSeen = new Date(openInterval.lastHeartbeatAt).getTime();
      if (now.getTime() - lastSeen <= IDLE_TIMEOUT_MS) {
        await tx.update(userActivityIntervals)
          .set({ lastHeartbeatAt: nowIso })
          .where(eq(userActivityIntervals.id, openInterval.id));
        return;
      }

      await tx.update(userActivityIntervals)
        .set({
          endedAt: new Date(lastSeen + IDLE_TIMEOUT_MS).toISOString(),
          endReason: "idle_timeout",
        })
        .where(eq(userActivityIntervals.id, openInterval.id));
    }

    await tx.insert(userActivityIntervals).values({
      userId,
      clientId,
      startedAt: nowIso,
      lastHeartbeatAt: nowIso,
    });
  });
}

export async function closeActivityClient(userId: string, clientId: string): Promise<void> {
  await db.update(userActivityIntervals)
    .set({
      endedAt: sql`GREATEST(${userActivityIntervals.startedAt}, ${userActivityIntervals.lastHeartbeatAt})`,
      endReason: "client_closed",
    })
    .where(and(
      eq(userActivityIntervals.userId, userId),
      eq(userActivityIntervals.clientId, clientId),
      isNull(userActivityIntervals.endedAt),
    ));
}

export async function closeExpiredActivityIntervals(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - IDLE_TIMEOUT_MS).toISOString();
  const result = await db.update(userActivityIntervals)
    .set({
      endedAt: sql`${userActivityIntervals.lastHeartbeatAt} + ${activityLimits.idleTimeoutSeconds} * INTERVAL '1 second'`,
      endReason: "idle_timeout",
    })
    .where(and(
      isNull(userActivityIntervals.endedAt),
      lt(userActivityIntervals.lastHeartbeatAt, cutoff),
    ))
    .returning({ id: userActivityIntervals.id });
  return result.length;
}

function rangeDates(from: string, to: string) {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

function addMergedDailyTotals(
  intervals: Array<{ start: number; end: number }>,
  rangeStart: number,
  rangeEnd: number,
): Array<{ date: string; seconds: number }> {
  const daily = new Map<string, Array<{ start: number; end: number }>>();
  for (const interval of intervals) {
    const start = Math.max(interval.start, rangeStart);
    const end = Math.min(interval.end, rangeEnd);
    if (end <= start) continue;
    let cursor = start;
    while (cursor < end) {
      const date = new Date(cursor).toISOString().slice(0, 10);
      const nextDay = Date.parse(`${date}T00:00:00.000Z`) + 86_400_000;
      const segmentEnd = Math.min(end, nextDay);
      const segments = daily.get(date) ?? [];
      segments.push({ start: cursor, end: segmentEnd });
      daily.set(date, segments);
      cursor = segmentEnd;
    }
  }

  return [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, segments]) => {
    segments.sort((a, b) => a.start - b.start);
    let totalMs = 0;
    let activeStart: number | null = null;
    let activeEnd = 0;
    for (const segment of segments) {
      if (activeStart === null) {
        activeStart = segment.start;
        activeEnd = segment.end;
      } else if (segment.start <= activeEnd) {
        activeEnd = Math.max(activeEnd, segment.end);
      } else {
        totalMs += activeEnd - activeStart;
        activeStart = segment.start;
        activeEnd = segment.end;
      }
    }
    if (activeStart !== null) totalMs += activeEnd - activeStart;
    return { date, seconds: Math.floor(totalMs / 1000) };
  });
}

async function getIntervalRows(userIds: string[], from: string, to: string) {
  if (!userIds.length) return [];
  const { start, end } = rangeDates(from, to);
  return db.select()
    .from(userActivityIntervals)
    .where(and(
      inArray(userActivityIntervals.userId, userIds),
      lt(userActivityIntervals.startedAt, end.toISOString()),
      or(isNull(userActivityIntervals.endedAt), gte(userActivityIntervals.endedAt, start.toISOString())),
    ));
}

function prepareIntervals(
  rows: typeof userActivityIntervals.$inferSelect[],
  now: number,
  rangeStart: number,
  rangeEnd: number,
) {
  return rows.map((row) => {
    const startedAt = new Date(row.startedAt).getTime();
    const lastHeartbeatAt = new Date(row.lastHeartbeatAt).getTime();
    const endedAt = row.endedAt
      ? new Date(row.endedAt).getTime()
      : Math.min(now, lastHeartbeatAt + IDLE_TIMEOUT_MS);
    return {
      id: row.id,
      start: Math.max(startedAt, rangeStart),
      end: Math.min(endedAt, rangeEnd),
      rawStart: row.startedAt,
      rawEnd: new Date(endedAt).toISOString(),
    };
  }).filter((item) => item.end > item.start);
}

export async function getUserActivityReport(userId: string, from: string, to: string) {
  const { start, end } = rangeDates(from, to);
  const rows = await getIntervalRows([userId], from, to);
  const intervals = prepareIntervals(rows, Date.now(), start.getTime(), end.getTime());
  const days = addMergedDailyTotals(
    intervals.map(({ start: intervalStart, end: intervalEnd }) => ({ start: intervalStart, end: intervalEnd })),
    start.getTime(),
    end.getTime(),
  );
  return {
    userId,
    from,
    to,
    estimated: true,
    totalSeconds: days.reduce((sum, day) => sum + day.seconds, 0),
    days,
    intervals: intervals.map((interval) => ({
      startedAt: interval.rawStart,
      endedAt: interval.rawEnd,
    })),
  };
}

export async function getActivityReportsForUsers(userIds: string[], from: string, to: string) {
  const { start, end } = rangeDates(from, to);
  const rows = await getIntervalRows(userIds, from, to);
  const byUser = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = byUser.get(row.userId) ?? [];
    group.push(row);
    byUser.set(row.userId, group);
  }
  const now = Date.now();
  const reports = new Map<string, { totalSeconds: number; days: Array<{ date: string; seconds: number }> }>();
  for (const userId of userIds) {
    const intervals = prepareIntervals(byUser.get(userId) ?? [], now, start.getTime(), end.getTime());
    const days = addMergedDailyTotals(
      intervals.map(({ start: intervalStart, end: intervalEnd }) => ({ start: intervalStart, end: intervalEnd })),
      start.getTime(),
      end.getTime(),
    );
    reports.set(userId, {
      totalSeconds: days.reduce((sum, day) => sum + day.seconds, 0),
      days,
    });
  }
  return reports;
}

export async function getActivityUsers(from: string, to: string) {
  const activeUsers = await db.select({
    id: users.id,
    firstName: users.firstName,
    lastName: users.lastName,
  }).from(users).where(isNull(users.deletedAt));
  const reports = await getActivityReportsForUsers(activeUsers.map((user) => user.id), from, to);
  return activeUsers.map((user) => ({
    ...user,
    ...(reports.get(user.id) ?? { totalSeconds: 0, days: [] }),
  }));
}

export function mergeActivityIntervals(
  intervals: Array<{ start: number; end: number }>,
  from: string,
  to: string,
) {
  const { start, end } = rangeDates(from, to);
  return addMergedDailyTotals(intervals, start.getTime(), end.getTime());
}
