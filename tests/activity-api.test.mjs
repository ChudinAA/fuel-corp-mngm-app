import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { pool as activityDbPool } from "../server/db.ts";
import { activityRetentionCutoff } from "../server/modules/activity/services/activity-retention.ts";
import { runActivityRetentionCleanup } from "../server/modules/activity/services/activity-maintenance-worker.ts";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const baseUrl = process.env.E2E_BASE_URL;
const email = process.env.E2E_ADMIN_EMAIL;
const password = process.env.E2E_ADMIN_PASSWORD;
let sessionCookie = "";
let userId = "";
let originalRoleId = null;
let temporaryRoleId = null;
let emptyRoleId = null;
let originalActivityRetentionSetting;
let activityRetentionSettingCaptured = false;

async function api(path, init = {}) {
  const headers = new Headers(init.headers);
  if (sessionCookie) headers.set("Cookie", sessionCookie);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(new URL(path, baseUrl), { ...init, headers });
  const body = await response.json().catch(() => null);
  return { response, body };
}

function shiftDate(date, days) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function mondayOf(date) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7));
  return value.toISOString().slice(0, 10);
}

test("activity heartbeat is deduplicated and reports are role-protected", async (t) => {
  t.after(async () => {
    if (userId && originalRoleId) {
      await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [originalRoleId, userId]);
      await pool.query("DELETE FROM user_activity_intervals WHERE user_id = $1", [userId]);
    }
    if (activityRetentionSettingCaptured) {
      if (originalActivityRetentionSetting === undefined) {
        await pool.query("DELETE FROM app_settings WHERE key = 'activity_retention_policy'");
      } else {
        await pool.query(
          `INSERT INTO app_settings (key, value) VALUES ('activity_retention_policy', $1)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
          [originalActivityRetentionSetting],
        );
      }
    }
    if (temporaryRoleId) await pool.query("DELETE FROM roles WHERE id = $1", [temporaryRoleId]);
    if (emptyRoleId) await pool.query("DELETE FROM roles WHERE id = $1", [emptyRoleId]);
    await pool.end();
    await activityDbPool.end();
  });

  const anonymous = await fetch(new URL("/api/activity/me?from=2026-11-28&to=2026-11-28", baseUrl));
  assert.equal(anonymous.status, 401);

  const registration = await fetch(new URL("/api/auth/register", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, firstName: "Activity", lastName: "Test" }),
  });
  assert.equal(registration.status, 201);
  const registered = await registration.json();
  userId = registered.id;
  originalRoleId = registered.roleId;
  sessionCookie = registration.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  assert.ok(sessionCookie);

  const originalRetentionSetting = await pool.query(
    "SELECT value FROM app_settings WHERE key = 'activity_retention_policy'",
  );
  activityRetentionSettingCaptured = true;
  if (originalRetentionSetting.rowCount > 0) {
    originalActivityRetentionSetting = originalRetentionSetting.rows[0].value;
  }
  const retentionSettings = await api("/api/settings/activity-retention");
  assert.equal(retentionSettings.response.status, 200);
  assert.equal(retentionSettings.body.retentionDays, 90);
  assert.equal(retentionSettings.body.enabled, false);
  assert.deepEqual(
    (await api("/api/settings/activity-retention", {
      method: "PUT",
      body: JSON.stringify({ retentionDays: null, enabled: true }),
    })).response.status,
    400,
  );
  const savedRetention = await api("/api/settings/activity-retention", {
    method: "PUT",
    body: JSON.stringify({ retentionDays: 30, enabled: false }),
  });
  assert.equal(savedRetention.response.status, 200);
  assert.deepEqual(savedRetention.body, { retentionDays: 30, enabled: false });

  const clientId = randomUUID();
  assert.equal((await api("/api/activity/heartbeat", { method: "POST", body: JSON.stringify({ clientId }) })).response.status, 204);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal((await api("/api/activity/heartbeat", { method: "POST", body: JSON.stringify({ clientId }) })).response.status, 204);
  assert.equal((await api("/api/activity/close", { method: "POST", body: JSON.stringify({ clientId }) })).response.status, 204);

  const count = await pool.query("SELECT COUNT(*)::int AS count FROM user_activity_intervals WHERE user_id = $1", [userId]);
  assert.equal(count.rows[0].count, 1);

  const timeZone = "Europe/Moscow";
  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const datePart = Object.fromEntries(dateParts.map((part) => [part.type, part.value]));
  const today = `${datePart.year}-${datePart.month}-${datePart.day}`;
  const query = new URLSearchParams({ from: today, to: today, timeZone }).toString();
  const personal = await api(`/api/activity/me?${query}`);
  assert.equal(personal.response.status, 200);
  assert.equal(personal.body.estimated, true);
  assert.equal(personal.body.intervals.length, 1);
  assert.equal(personal.body.timeZone, timeZone);
  assert.equal(personal.body.days.length, 1);
  assert.ok(personal.body.weeks.length >= 1);
  assert.match(personal.body.intervals[0].startedAt, /Z$/);
  const currentWeek = personal.body.weeks.find((week) => week.isCurrentWeek);
  assert.ok(currentWeek);
  assert.equal(currentWeek.comparisonPeriod, "current_week_partial");
  assert.equal(currentWeek.isPartial, true);

  const reversedRange = new URLSearchParams({
    from: shiftDate(today, 1),
    to: today,
    timeZone,
  });
  const reversedPersonal = await api(`/api/activity/me?${reversedRange}`);
  assert.equal(reversedPersonal.response.status, 400);
  assert.match(reversedPersonal.body.message, /раньше|позже|начала|окончания/i);
  const overlongRange = new URLSearchParams({
    from: shiftDate(today, -31),
    to: today,
    timeZone,
  });
  const overlongTeam = await api(`/api/activity/users?${overlongRange}`);
  assert.equal(overlongTeam.response.status, 400);
  assert.match(overlongTeam.body.message, /31/);

  const manager = await api(`/api/activity/users?${query}`);
  assert.equal(manager.response.status, 200);
  assert.ok(manager.body.some((entry) => entry.id === userId && entry.timeZone === timeZone));
  const detail = await api(`/api/activity/users/${userId}?${query}`);
  assert.equal(detail.response.status, 200);
  assert.equal(detail.body.timeZone, timeZone);

  const targetWeek = shiftDate(mondayOf(today), -7);
  const previousWeek = shiftDate(targetWeek, -7);
  const targetIntervalClientId = randomUUID();
  const previousIntervalClientId = randomUUID();
  await pool.query(
    `INSERT INTO user_activity_intervals
       (user_id, client_id, started_at, last_heartbeat_at, ended_at, end_reason)
     VALUES
       ($1, $2, $3, $4, $5, 'client_closed'),
       ($1, $6, $7, $8, $9, 'client_closed')`,
    [
      userId,
      targetIntervalClientId,
      `${targetWeek} 10:00:00.000`,
      `${targetWeek} 11:30:00.000`,
      `${targetWeek} 11:30:00.000`,
      previousIntervalClientId,
      `${previousWeek} 10:00:00.000`,
      `${previousWeek} 10:20:00.000`,
      `${previousWeek} 10:20:00.000`,
    ],
  );
  const targetQuery = new URLSearchParams({
    from: targetWeek,
    to: shiftDate(targetWeek, 6),
    timeZone: "UTC",
  }).toString();
  const comparedReport = await api(`/api/activity/me?${targetQuery}`);
  assert.equal(comparedReport.response.status, 200);
  const comparedWeek = comparedReport.body.weeks.find((week) => week.weekStart === targetWeek);
  assert.equal(comparedWeek.seconds, 5_400);
  assert.equal(comparedWeek.previousWeekStart, previousWeek);
  assert.equal(comparedWeek.previousSeconds, 1_200);
  assert.equal(comparedWeek.changeSeconds, 4_200);
  assert.equal(comparedWeek.comparisonPeriod, "full_week");
  const teamCompared = await api(`/api/activity/users?${targetQuery}`);
  const comparedUser = teamCompared.body.find((entry) => entry.id === userId);
  assert.equal(comparedUser.weeks.find((week) => week.weekStart === targetWeek).previousSeconds, 1_200);

  const emptyWeek = shiftDate(targetWeek, -14);
  const emptyWeekQuery = new URLSearchParams({
    from: emptyWeek,
    to: shiftDate(emptyWeek, 6),
    timeZone: "UTC",
  }).toString();
  const emptyBaselineReport = await api(`/api/activity/me?${emptyWeekQuery}`);
  const emptyBaselineWeek = emptyBaselineReport.body.weeks.find((week) => week.weekStart === emptyWeek);
  assert.equal(emptyBaselineWeek.previousSeconds, 0);
  assert.equal(emptyBaselineWeek.changeSeconds, 0);

  await pool.query(
    `INSERT INTO user_activity_intervals
       (user_id, client_id, started_at, last_heartbeat_at, ended_at, end_reason)
     VALUES
       ($1, $2, '2026-03-09 14:00:00.000', '2026-03-09 14:30:00.000',
        '2026-03-09 14:30:00.000', 'client_closed'),
       ($1, $3, '2026-03-02 15:00:00.000', '2026-03-02 15:20:00.000',
        '2026-03-02 15:20:00.000', 'client_closed')`,
    [userId, randomUUID(), randomUUID()],
  );
  const dstQuery = new URLSearchParams({
    from: "2026-03-09",
    to: "2026-03-15",
    timeZone: "America/New_York",
  }).toString();
  const dstReport = await api(`/api/activity/me?${dstQuery}`);
  const dstWeek = dstReport.body.weeks.find((week) => week.weekStart === "2026-03-09");
  assert.equal(dstWeek.seconds, 1_800);
  assert.equal(dstWeek.previousSeconds, 1_200);
  assert.equal(dstWeek.changeSeconds, 600);

  const csvResponse = await fetch(new URL(`/api/activity/users/export?${query}`, baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(csvResponse.status, 200);
  assert.match(csvResponse.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(csvResponse.headers.get("content-disposition") ?? "", /activity_.*\.csv/);
  const csv = await csvResponse.text();
  assert.match(csv, /Europe\/Moscow/);
  assert.match(csv, /не табель рабочего времени/);
  assert.match(csv, /Activity/);
  assert.match(csv, /Итого/);
  assert.match(csv, /Неделя/);

  const reportAudit = await pool.query(
    "SELECT COUNT(*)::int AS count FROM audit_log WHERE entity_type = 'user_activity_report' AND user_id = $1",
    [userId],
  );
  assert.ok(reportAudit.rows[0].count >= 3);
  const exportAudit = await pool.query(
    `SELECT new_data ->> 'timeZone' AS time_zone, new_data ->> 'scope' AS scope
     FROM audit_log
     WHERE entity_type = 'user_activity_report' AND user_id = $1
     ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
  assert.equal(exportAudit.rows[0].time_zone, timeZone);
  assert.equal(exportAudit.rows[0].scope, "team_export");

  const filterRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`activity-filter-${randomUUID()}`, ["activity.view"]],
  );
  temporaryRoleId = filterRole.rows[0].id;
  const noMembersRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`activity-empty-${randomUUID()}`, ["activity.view"]],
  );
  emptyRoleId = noMembersRole.rows[0].id;
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [temporaryRoleId, userId]);

  const availableRoles = await api("/api/activity/roles");
  assert.equal(availableRoles.response.status, 200);
  assert.ok(availableRoles.body.some((role) => role.id === temporaryRoleId));
  const directFilteredQuery = new URLSearchParams({
    from: today,
    to: today,
    timeZone,
    roleId: temporaryRoleId,
  }).toString();
  const directFilteredReport = await api(`/api/activity/users?${directFilteredQuery}`);
  assert.equal(directFilteredReport.response.status, 200);
  assert.deepEqual(directFilteredReport.body.map((entry) => entry.id), [userId]);
  const multiRoleQuery = new URLSearchParams({
    from: today,
    to: today,
    timeZone,
  });
  multiRoleQuery.append("roleId", temporaryRoleId);
  multiRoleQuery.append("roleId", emptyRoleId);
  const multiRoleReport = await api(`/api/activity/users?${multiRoleQuery}`);
  assert.equal(multiRoleReport.response.status, 200);
  assert.deepEqual(multiRoleReport.body.map((entry) => entry.id), [userId]);
  const noMembersQuery = new URLSearchParams({
    from: today,
    to: today,
    timeZone,
    roleId: emptyRoleId,
  }).toString();
  const noMembersReport = await api(`/api/activity/users?${noMembersQuery}`);
  assert.equal(noMembersReport.response.status, 200);
  assert.deepEqual(noMembersReport.body, []);
  const summaryFilterAudit = await pool.query(
    `SELECT new_data -> 'roleIds' AS role_ids
     FROM audit_log
     WHERE entity_type = 'user_activity_report' AND user_id = $1
       AND new_data ->> 'scope' = 'team_summary'
     ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
  assert.deepEqual(summaryFilterAudit.rows[0].role_ids, [emptyRoleId]);
  const filteredCsvResponse = await fetch(new URL(`/api/activity/users/export?${noMembersQuery}`, baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(filteredCsvResponse.status, 200);
  assert.doesNotMatch(await filteredCsvResponse.text(), /Activity/);
  const filteredAudit = await pool.query(
    `SELECT new_data -> 'roleIds' AS role_ids, new_data ->> 'scope' AS scope
     FROM audit_log
     WHERE entity_type = 'user_activity_report' AND user_id = $1
     ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
  assert.deepEqual(filteredAudit.rows[0].role_ids, [emptyRoleId]);
  assert.equal(filteredAudit.rows[0].scope, "team_export");
  assert.equal((await api(`/api/activity/users?${new URLSearchParams({
    from: today,
    to: today,
    timeZone,
    roleId: "not-a-role-id",
  })}`)).response.status, 400);
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [originalRoleId, userId]);

  const staleClientId = randomUUID();
  assert.equal((await api("/api/activity/heartbeat", {
    method: "POST",
    body: JSON.stringify({ clientId: staleClientId }),
  })).response.status, 204);
  await pool.query(
    `UPDATE user_activity_intervals
     SET started_at = NOW() - INTERVAL '10 minutes',
         last_heartbeat_at = NOW() - INTERVAL '10 minutes'
     WHERE user_id = $1 AND client_id = $2 AND ended_at IS NULL`,
    [userId, staleClientId],
  );
  assert.equal((await api("/api/activity/heartbeat", {
    method: "POST",
    body: JSON.stringify({ clientId: staleClientId }),
  })).response.status, 204);
  const expired = await pool.query(
    `SELECT end_reason, COUNT(*)::int AS count
     FROM user_activity_intervals
     WHERE user_id = $1 AND client_id = $2
     GROUP BY end_reason`,
    [userId, staleClientId],
  );
  assert.ok(expired.rows.some((row) => row.end_reason === "idle_timeout" && row.count === 1));
  assert.ok(expired.rows.some((row) => row.end_reason === null && row.count === 1));

  const retentionNow = new Date("2026-03-20T12:00:00.000Z");
  const staleEnd = new Date(retentionNow.getTime() - 60 * 24 * 60 * 60 * 1000).toISOString();
  const recentEnd = new Date(retentionNow.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const cutoff = activityRetentionCutoff(retentionNow, 30);
  await pool.query(
    `INSERT INTO user_activity_intervals
       (user_id, client_id, started_at, last_heartbeat_at, ended_at, end_reason)
     SELECT $1, 'retention-test-stale-' || n, $2, $2, $2, 'client_closed'
     FROM generate_series(1, 501) AS n`,
    [userId, staleEnd],
  );
  await pool.query(
    `INSERT INTO user_activity_intervals
       (user_id, client_id, started_at, last_heartbeat_at, ended_at, end_reason)
     VALUES
       ($1, 'retention-test-boundary', $2, $2, $2, 'client_closed'),
       ($1, 'retention-test-recent', $3, $3, $3, 'client_closed'),
       ($1, 'retention-test-open', $2, $4, NULL, NULL)`,
    [userId, cutoff, recentEnd, retentionNow.toISOString()],
  );
  assert.equal(await runActivityRetentionCleanup(retentionNow), 0);
  const enabledRetention = await api("/api/settings/activity-retention", {
    method: "PUT",
    body: JSON.stringify({ retentionDays: 30, enabled: true }),
  });
  assert.equal(enabledRetention.response.status, 200);
  assert.equal(await runActivityRetentionCleanup(retentionNow), 500);
  const firstRetentionRun = await api("/api/settings/activity-retention");
  assert.deepEqual(firstRetentionRun.body.lastRun, {
    at: retentionNow.toISOString(),
    deletedCount: 500,
  });
  const staleAfterFirstPass = await pool.query(
    `SELECT COUNT(*)::int AS count FROM user_activity_intervals
     WHERE user_id = $1 AND client_id LIKE 'retention-test-stale-%'`,
    [userId],
  );
  assert.equal(staleAfterFirstPass.rows[0].count, 1);
  assert.equal(await runActivityRetentionCleanup(retentionNow), 1);
  assert.equal(await runActivityRetentionCleanup(retentionNow), 0);
  const retainedIntervals = await pool.query(
    `SELECT client_id, ended_at IS NULL AS is_open FROM user_activity_intervals
     WHERE user_id = $1 AND client_id LIKE 'retention-test-%'`,
    [userId],
  );
  assert.deepEqual(
    retainedIntervals.rows.map((row) => [row.client_id, row.is_open]).sort(),
    [
      ["retention-test-boundary", false],
      ["retention-test-open", true],
      ["retention-test-recent", false],
    ],
  );

  const reportAuditBeforeDeniedRequests = await pool.query(
    "SELECT COUNT(*)::int AS count FROM audit_log WHERE entity_type = 'user_activity_report' AND user_id = $1",
    [userId],
  );
  await pool.query("UPDATE roles SET permissions = $1 WHERE id = $2", [[], temporaryRoleId]);
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [temporaryRoleId, userId]);
  assert.equal((await api(`/api/activity/users?${query}`)).response.status, 403);
  assert.equal((await api(`/api/activity/users/export?${query}`)).response.status, 403);
  assert.equal((await api("/api/activity/roles")).response.status, 403);
  assert.equal((await api(`/api/activity/users/${userId}?${query}`)).response.status, 403);
  assert.equal((await api("/api/settings/activity-retention")).response.status, 403);
  assert.equal((await api("/api/settings/activity-retention", {
    method: "PUT",
    body: JSON.stringify({ retentionDays: 30, enabled: true }),
  })).response.status, 403);
  const deniedAudit = await pool.query(
    "SELECT COUNT(*)::int AS count FROM audit_log WHERE entity_type = 'user_activity_report' AND user_id = $1",
    [userId],
  );
  assert.equal(deniedAudit.rows[0].count, reportAuditBeforeDeniedRequests.rows[0].count);
  assert.equal((await api(`/api/activity/me?${query}`)).response.status, 200);
  await pool.query("UPDATE users SET role_id = NULL WHERE id = $1", [userId]);
  assert.equal((await api(`/api/activity/users?${query}`)).response.status, 403);
  assert.equal((await api(`/api/activity/me?${query}`)).response.status, 200);
});
