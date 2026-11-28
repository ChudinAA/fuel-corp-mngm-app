import assert from "node:assert/strict";
import test from "node:test";
import { activityHeartbeatSchema, activityRangeSchema } from "./activity-contract";
import { mergeActivityIntervals } from "./services/activity-service";

test("heartbeat accepts only a UUID and does not accept client-supplied identity", () => {
  assert.equal(activityHeartbeatSchema.safeParse({ clientId: "54f89f5a-fab4-4de4-9a19-2220cfeeefff" }).success, true);
  assert.equal(activityHeartbeatSchema.safeParse({ clientId: "x", userId: "another-user" }).success, false);
});

test("activity report dates are ordered and limited to 31 days", () => {
  assert.equal(activityRangeSchema.safeParse({ from: "2026-11-01", to: "2026-11-30" }).success, true);
  assert.equal(activityRangeSchema.safeParse({ from: "2026-11-03", to: "2026-11-01" }).success, false);
  assert.equal(activityRangeSchema.safeParse({ from: "2026-10-01", to: "2026-11-01" }).success, false);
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
