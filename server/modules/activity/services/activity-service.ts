import { and, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../../db";
import { users } from "../../users/entities/users";
import { roles } from "../../users/entities/roles";
import { userActivityIntervals } from "../entities/activity-interval";
import { activityLimits } from "../activity-contract";
import {
  activityDateInTimeZone,
  activityLocalDayStart,
  activityNextLocalDayStart,
} from "./activity-time-zone";

const IDLE_TIMEOUT_MS = activityLimits.idleTimeoutSeconds * 1000;

type ActivityWeekPeriod = "full_week" | "selected_days" | "current_week_partial";

type ActivityWeekReport = {
  weekStart: string;
  seconds: number;
  previousWeekStart: string;
  previousSeconds: number;
  changeSeconds: number;
  comparisonFrom: string;
  comparisonTo: string;
  comparisonPeriod: ActivityWeekPeriod;
  isPartial: boolean;
  isCurrentWeek: boolean;
};

function storedTimestampToEpoch(value: string): number {
  const timestamp = value.trim().replace(" ", "T");
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp);
  return Date.parse(hasZone ? timestamp : `${timestamp}Z`);
}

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
      const lastSeen = storedTimestampToEpoch(openInterval.lastHeartbeatAt);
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

function rangeDates(from: string, to: string, timeZone: string) {
  const nextDate = new Date(`${to}T00:00:00.000Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  return {
    start: activityLocalDayStart(from, timeZone),
    end: activityLocalDayStart(nextDate.toISOString().slice(0, 10), timeZone),
  };
}

function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function weekStartFor(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7));
  return value.toISOString().slice(0, 10);
}

function getWeeksInRange(from: string, to: string) {
  const weeks: Array<{ weekStart: string; seconds: number }> = [];
  const lastWeekStart = weekStartFor(to);
  for (let weekStart = weekStartFor(from); weekStart <= lastWeekStart; weekStart = addCalendarDays(weekStart, 7)) {
    weeks.push({ weekStart, seconds: 0 });
  }
  return weeks;
}

export function buildActivityWeekComparisonWindows(
  weeks: Array<{ weekStart: string; seconds: number }>,
  from: string,
  to: string,
  timeZone: string,
  now = Date.now(),
) {
  const today = activityDateInTimeZone(now, timeZone);
  const currentWeekStart = weekStartFor(today);
  const dayAfterTo = addCalendarDays(to, 1);

  return weeks.map((week) => {
    const weekEnd = addCalendarDays(week.weekStart, 7);
    const selectedStart = from > week.weekStart ? from : week.weekStart;
    const selectedEnd = dayAfterTo < weekEnd ? dayAfterTo : weekEnd;
    const isCurrentWeek = week.weekStart === currentWeekStart;
    const currentEnd = isCurrentWeek
      ? [selectedEnd, addCalendarDays(today, 1)].sort()[0]
      : selectedEnd;
    const safeCurrentEnd = currentEnd < selectedStart ? selectedStart : currentEnd;
    const isFullWeek = selectedStart === week.weekStart && safeCurrentEnd === weekEnd;
    const period = isCurrentWeek
      ? "current_week_partial" as const
      : isFullWeek
        ? "full_week" as const
        : "selected_days" as const;

    return {
      weekStart: week.weekStart,
      previousWeekStart: addCalendarDays(week.weekStart, -7),
      comparisonFrom: addCalendarDays(selectedStart, -7),
      comparisonToExclusive: addCalendarDays(safeCurrentEnd, -7),
      period,
      isPartial: period !== "full_week",
      isCurrentWeek,
    };
  });
}

function addMergedDailyTotals(
  intervals: Array<{ start: number; end: number }>,
  rangeStart: number,
  rangeEnd: number,
  timeZone: string,
): Array<{ date: string; seconds: number }> {
  const daily = new Map<string, Array<{ start: number; end: number }>>();
  for (const interval of intervals) {
    const start = Math.max(interval.start, rangeStart);
    const end = Math.min(interval.end, rangeEnd);
    if (end <= start) continue;
    let cursor = start;
    while (cursor < end) {
      const localDate = activityDateInTimeZone(cursor, timeZone);
      const nextDay = activityNextLocalDayStart(cursor, timeZone);
      const segmentEnd = Math.min(end, nextDay);
      const segments = daily.get(localDate) ?? [];
      segments.push({ start: cursor, end: segmentEnd });
      daily.set(localDate, segments);
      cursor = segmentEnd;
    }
  }

  let dayCursor = rangeStart;
  while (dayCursor < rangeEnd) {
    const localDate = activityDateInTimeZone(dayCursor, timeZone);
    if (!daily.has(localDate)) daily.set(localDate, []);
    const nextDay = activityNextLocalDayStart(dayCursor, timeZone);
    if (nextDay <= dayCursor) break;
    dayCursor = Math.min(nextDay, rangeEnd);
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

export function aggregateActivityWeeks(days: Array<{ date: string; seconds: number }>) {
  const totals = new Map<string, number>();
  for (const day of days) {
    const date = new Date(`${day.date}T00:00:00.000Z`);
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - daysSinceMonday);
    const weekStart = date.toISOString().slice(0, 10);
    totals.set(weekStart, (totals.get(weekStart) ?? 0) + day.seconds);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, seconds]) => ({ weekStart, seconds }));
}

function addPreviousWeekComparisons(
  weeks: Array<{ weekStart: string; seconds: number }>,
  rows: typeof userActivityIntervals.$inferSelect[],
  from: string,
  to: string,
  timeZone: string,
  now: number,
): ActivityWeekReport[] {
  const windows = buildActivityWeekComparisonWindows(weeks, from, to, timeZone, now);
  if (!windows.length) return [];
  const queryFrom = windows.reduce(
    (earliest, window) => window.comparisonFrom < earliest ? window.comparisonFrom : earliest,
    from,
  );
  const { start: queryStart } = rangeDates(queryFrom, to, timeZone);
  const { end: queryEnd } = rangeDates(from, to, timeZone);
  const intervals = prepareIntervals(rows, now, queryStart, queryEnd)
    .map(({ start, end }) => ({ start, end }));

  return weeks.map((week) => {
    const window = windows.find((candidate) => candidate.weekStart === week.weekStart)!;
    const previousStart = activityLocalDayStart(window.comparisonFrom, timeZone);
    const previousEnd = activityLocalDayStart(window.comparisonToExclusive, timeZone);
    const previousDays = previousEnd > previousStart
      ? addMergedDailyTotals(intervals, previousStart, previousEnd, timeZone)
      : [];
    const previousSeconds = previousDays.reduce((sum, day) => sum + day.seconds, 0);
    return {
      ...week,
      previousWeekStart: window.previousWeekStart,
      previousSeconds,
      changeSeconds: week.seconds - previousSeconds,
      comparisonFrom: window.comparisonFrom,
      comparisonTo: addCalendarDays(window.comparisonToExclusive, -1),
      comparisonPeriod: window.period,
      isPartial: window.isPartial,
      isCurrentWeek: window.isCurrentWeek,
    };
  });
}

async function getIntervalRows(userIds: string[], from: string, to: string, timeZone: string) {
  if (!userIds.length) return [];
  const { start, end } = rangeDates(from, to, timeZone);
  return db.select()
    .from(userActivityIntervals)
    .where(and(
      inArray(userActivityIntervals.userId, userIds),
      lt(userActivityIntervals.startedAt, new Date(end).toISOString()),
      or(isNull(userActivityIntervals.endedAt), gte(userActivityIntervals.endedAt, new Date(start).toISOString())),
    ));
}

function prepareIntervals(
  rows: typeof userActivityIntervals.$inferSelect[],
  now: number,
  rangeStart: number,
  rangeEnd: number,
) {
  return rows.map((row) => {
    const startedAt = storedTimestampToEpoch(row.startedAt);
    const lastHeartbeatAt = storedTimestampToEpoch(row.lastHeartbeatAt);
    const endedAt = row.endedAt
      ? storedTimestampToEpoch(row.endedAt)
      : Math.min(now, lastHeartbeatAt + IDLE_TIMEOUT_MS);
    return {
      id: row.id,
      start: Math.max(startedAt, rangeStart),
      end: Math.min(endedAt, rangeEnd),
      rawStart: new Date(startedAt).toISOString(),
      rawEnd: new Date(endedAt).toISOString(),
    };
  }).filter((item) => item.end > item.start);
}

export async function getUserActivityReport(
  userId: string,
  from: string,
  to: string,
  timeZone = "Europe/Moscow",
) {
  const { start, end } = rangeDates(from, to, timeZone);
  const reportWeeks = getWeeksInRange(from, to);
  const windows = buildActivityWeekComparisonWindows(reportWeeks, from, to, timeZone);
  const queryFrom = windows.reduce(
    (earliest, window) => window.comparisonFrom < earliest ? window.comparisonFrom : earliest,
    from,
  );
  const rows = await getIntervalRows([userId], queryFrom, to, timeZone);
  const now = Date.now();
  const intervals = prepareIntervals(rows, now, start, end);
  const days = addMergedDailyTotals(
    intervals.map(({ start: intervalStart, end: intervalEnd }) => ({ start: intervalStart, end: intervalEnd })),
    start,
    end,
    timeZone,
  );
  return {
    userId,
    from,
    to,
    timeZone,
    estimated: true,
    totalSeconds: days.reduce((sum, day) => sum + day.seconds, 0),
    days,
    weeks: addPreviousWeekComparisons(aggregateActivityWeeks(days), rows, from, to, timeZone, now),
    intervals: intervals.map((interval) => ({
      startedAt: interval.rawStart,
      endedAt: interval.rawEnd,
    })),
  };
}

export async function getActivityReportsForUsers(
  userIds: string[],
  from: string,
  to: string,
  timeZone = "Europe/Moscow",
) {
  const reportWeeks = getWeeksInRange(from, to);
  const windows = buildActivityWeekComparisonWindows(reportWeeks, from, to, timeZone);
  const queryFrom = windows.reduce(
    (earliest, window) => window.comparisonFrom < earliest ? window.comparisonFrom : earliest,
    from,
  );
  const { start, end } = rangeDates(from, to, timeZone);
  const rows = await getIntervalRows(userIds, queryFrom, to, timeZone);
  const byUser = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = byUser.get(row.userId) ?? [];
    group.push(row);
    byUser.set(row.userId, group);
  }
  const now = Date.now();
  const reports = new Map<string, {
    totalSeconds: number;
    days: Array<{ date: string; seconds: number }>;
    weeks: ActivityWeekReport[];
    timeZone: string;
  }>();
  for (const userId of userIds) {
    const userRows = byUser.get(userId) ?? [];
    const intervals = prepareIntervals(userRows, now, start, end);
    const days = addMergedDailyTotals(
      intervals.map(({ start: intervalStart, end: intervalEnd }) => ({ start: intervalStart, end: intervalEnd })),
      start,
      end,
      timeZone,
    );
    reports.set(userId, {
      totalSeconds: days.reduce((sum, day) => sum + day.seconds, 0),
      days,
      weeks: addPreviousWeekComparisons(
        aggregateActivityWeeks(days),
        userRows,
        from,
        to,
        timeZone,
        now,
      ),
      timeZone,
    });
  }
  return reports;
}

export async function getActivityUsers(
  from: string,
  to: string,
  timeZone = "Europe/Moscow",
  roleIds: string[] = [],
) {
  const activeUsers = await db.select({
    id: users.id,
    firstName: users.firstName,
    lastName: users.lastName,
  }).from(users).where(and(
    isNull(users.deletedAt),
    ...(roleIds.length ? [inArray(users.roleId, roleIds)] : []),
  ));
  const reports = await getActivityReportsForUsers(activeUsers.map((user) => user.id), from, to, timeZone);
  return activeUsers.map((user) => ({
    ...user,
    ...(reports.get(user.id) ?? { totalSeconds: 0, days: [], weeks: [], timeZone }),
  }));
}

export async function getActivityRoles() {
  return db.select({ id: roles.id, name: roles.name })
    .from(roles)
    .where(isNull(roles.deletedAt))
    .orderBy(roles.name);
}

export function mergeActivityIntervals(
  intervals: Array<{ start: number; end: number }>,
  from: string,
  to: string,
  timeZone = "Europe/Moscow",
) {
  const { start, end } = rangeDates(from, to, timeZone);
  return addMergedDailyTotals(intervals, start, end, timeZone);
}
