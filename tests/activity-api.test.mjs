import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const baseUrl = process.env.E2E_BASE_URL;
const email = process.env.E2E_ADMIN_EMAIL;
const password = process.env.E2E_ADMIN_PASSWORD;
let sessionCookie = "";
let userId = "";
let originalRoleId = null;
let temporaryRoleId = null;

async function api(path, init = {}) {
  const headers = new Headers(init.headers);
  if (sessionCookie) headers.set("Cookie", sessionCookie);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(new URL(path, baseUrl), { ...init, headers });
  const body = await response.json().catch(() => null);
  return { response, body };
}

test("activity heartbeat is deduplicated and reports are role-protected", async (t) => {
  t.after(async () => {
    if (userId && originalRoleId) {
      await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [originalRoleId, userId]);
      await pool.query("DELETE FROM user_activity_intervals WHERE user_id = $1", [userId]);
    }
    if (temporaryRoleId) await pool.query("DELETE FROM roles WHERE id = $1", [temporaryRoleId]);
    await pool.end();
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

  const clientId = randomUUID();
  assert.equal((await api("/api/activity/heartbeat", { method: "POST", body: JSON.stringify({ clientId }) })).response.status, 204);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal((await api("/api/activity/heartbeat", { method: "POST", body: JSON.stringify({ clientId }) })).response.status, 204);
  assert.equal((await api("/api/activity/close", { method: "POST", body: JSON.stringify({ clientId }) })).response.status, 204);

  const count = await pool.query("SELECT COUNT(*)::int AS count FROM user_activity_intervals WHERE user_id = $1", [userId]);
  assert.equal(count.rows[0].count, 1);

  const today = new Date().toISOString().slice(0, 10);
  const personal = await api(`/api/activity/me?from=${today}&to=${today}`);
  assert.equal(personal.response.status, 200);
  assert.equal(personal.body.estimated, true);
  assert.equal(personal.body.intervals.length, 1);

  const manager = await api(`/api/activity/users?from=${today}&to=${today}`);
  assert.equal(manager.response.status, 200);
  assert.ok(manager.body.some((entry) => entry.id === userId));

  const role = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`activity-viewer-${randomUUID()}`, []],
  );
  temporaryRoleId = role.rows[0].id;
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [temporaryRoleId, userId]);
  assert.equal((await api(`/api/activity/users?from=${today}&to=${today}`)).response.status, 403);
  assert.equal((await api(`/api/activity/me?from=${today}&to=${today}`)).response.status, 200);
});
