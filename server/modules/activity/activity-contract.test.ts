import assert from "node:assert/strict";
import test from "node:test";
import { activityHeartbeatSchema, activityRangeSchema } from "./activity-contract";
import {
  aggregateActivityWeeks,
  buildActivityWeekComparisonWindows,
  mergeActivityIntervals,
} from "./services/activity-service";
import {
  activityRetentionCutoff,
  activityRetentionUpdateSchema,
  parseActivityRetentionPolicy,
} from "./services/activity-retention";

test("heartbeat accepts only a UUID and does not accept client-supplied identity", () => {
  assert.equal(activityHeartbeatSchema.safeParse({ clientId: "54f89f5a-fab4-4de4-9a19-2220cfeeefff" }).success, true);
  assert.equal(activityHeartbeatSchema.safeParse({ clientId: "x", userId: "another-user" }).success, false);
});

test("activity report dates are ordered and limited to 31 days", () => {
  assert.equal(activityRangeSchema.safeParse({ from: "2026-11-01", to: "2026-11-30" }).success, true);
  assert.equal(activityRangeSchema.safeParse({ from: "2026-11-03", to: "2026-11-01" }).success, false);
  assert.equal(activityRangeSchema.safeParse({ from: "2026-10-01", to: "2026-11-01" }).success, false);
  assert.equal(activityRangeSchema.safeParse({
    from: "2026-11-01",
    to: "2026-11-02",
    timeZone: "Mars/Olympus",
  }).success, false);
});

test("overlapping tabs and devices count as one active interval", () => {
  const from = "2026-11-28";
  const to = "2026-11-28";
  const midnight = Date.parse(`${from}T00:00:00.000Z`);
  assert.deepEqual(mergeActivityIntervals([
    { start: midnight + 1_000, end: midnight + 60_000 },
    { start: midnight + 30_000, end: midnight + 90_000 },
  ], from, to), [{ date: from, seconds: 89 }]);
});

test("activity totals split by the selected local timezone and handle daylight-saving days", () => {
  assert.deepEqual(mergeActivityIntervals([
    {
      start: Date.parse("2026-11-28T20:30:00.000Z"),
      end: Date.parse("2026-11-28T21:30:00.000Z"),
    },
  ], "2026-11-28", "2026-11-29", "Europe/Moscow"), [
    { date: "2026-11-28", seconds: 1800 },
    { date: "2026-11-29", seconds: 1800 },
  ]);

  assert.deepEqual(mergeActivityIntervals([
    {
      start: Date.parse("2026-03-08T06:30:00.000Z"),
      end: Date.parse("2026-03-08T07:30:00.000Z"),
    },
  ], "2026-03-08", "2026-03-08", "America/New_York"), [
    { date: "2026-03-08", seconds: 3600 },
  ]);
});

test("activity reports include zero-activity days and weekly totals", () => {
  assert.deepEqual(mergeActivityIntervals([], "2026-11-28", "2026-11-30", "UTC"), [
    { date: "2026-11-28", seconds: 0 },
    { date: "2026-11-29", seconds: 0 },
    { date: "2026-11-30", seconds: 0 },
  ]);
  assert.deepEqual(aggregateActivityWeeks([
    { date: "2026-11-27", seconds: 120 },
    { date: "2026-11-29", seconds: 60 },
    { date: "2026-11-30", seconds: 30 },
  ]), [
    { weekStart: "2026-11-23", seconds: 180 },
    { weekStart: "2026-11-30", seconds: 30 },
  ]);
});

test("weekly comparisons use the same local calendar days in the previous week", () => {
  const window = buildActivityWeekComparisonWindows(
    [{ weekStart: "2026-03-09", seconds: 600 }],
    "2026-03-09",
    "2026-03-15",
    "America/New_York",
    Date.parse("2026-03-11T12:00:00.000Z"),
  )[0];

  assert.deepEqual(window, {
    weekStart: "2026-03-09",
    previousWeekStart: "2026-03-02",
    comparisonFrom: "2026-03-02",
    comparisonToExclusive: "2026-03-05",
    period: "current_week_partial",
    isPartial: true,
    isCurrentWeek: true,
  });

  const selectedDays = buildActivityWeekComparisonWindows(
    [{ weekStart: "2026-11-23", seconds: 600 }],
    "2026-11-25",
    "2026-11-26",
    "UTC",
    Date.parse("2026-12-01T12:00:00.000Z"),
  )[0];
  assert.equal(selectedDays.comparisonFrom, "2026-11-18");
  assert.equal(selectedDays.comparisonToExclusive, "2026-11-20");
  assert.equal(selectedDays.period, "selected_days");
});

test("activity retention remains disabled until a valid period is configured", () => {
  assert.deepEqual(parseActivityRetentionPolicy(null), {
    retentionDays: null,
    enabled: false,
  });
  assert.equal(activityRetentionUpdateSchema.safeParse({
    retentionDays: null,
    enabled: true,
  }).success, false);
  assert.equal(activityRetentionUpdateSchema.safeParse({
    retentionDays: 90,
    enabled: true,
  }).success, true);
  assert.equal(activityRetentionUpdateSchema.safeParse({
    retentionDays: 0,
    enabled: false,
  }).success, false);
  assert.deepEqual(parseActivityRetentionPolicy("invalid"), {
    retentionDays: null,
    enabled: false,
  });
});

test("activity retention cutoff uses UTC-naive timestamps and full-day durations", () => {
  assert.equal(
    activityRetentionCutoff(new Date("2026-11-28T12:00:00.000Z"), 30),
    "2026-10-29 12:00:00",
  );
});
