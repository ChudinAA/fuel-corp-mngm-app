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

test("onboarding API filters by role and persists resumable, versioned progress", async (t) => {
  t.after(async () => {
    if (userId && originalRoleId) {
      await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [originalRoleId, userId]);
    }
    if (userId) {
      await pool.query("DELETE FROM onboarding_progress WHERE user_id = $1", [userId]);
    }
    if (temporaryRoleId) {
      await pool.query("DELETE FROM roles WHERE id = $1", [temporaryRoleId]);
    }
    await pool.end();
  });

  const anonymous = await fetch(new URL("/api/onboarding", baseUrl));
  assert.equal(anonymous.status, 401);

  const registration = await fetch(new URL("/api/auth/register", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      firstName: "Onboarding",
      lastName: "Test",
    }),
  });
  assert.equal(registration.status, 201);
  const registeredUser = await registration.json();
  userId = registeredUser.id;
  originalRoleId = registeredUser.roleId;
  sessionCookie = registration.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  assert.ok(sessionCookie);

  const initial = await api("/api/onboarding");
  assert.equal(initial.response.status, 200);
  assert.equal(initial.body.scenario.roleName, "Админ");
  assert.equal(initial.body.shouldAutoStart, true);
  assert.ok(initial.body.scenario.steps.some((step) => step.id === "section-admin"));

  const roleName = `role-onboarding-test-${randomUUID()}`;
  const insertedRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [roleName, ["opt.view", "opt.create"]],
  );
  temporaryRoleId = insertedRole.rows[0].id;
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [temporaryRoleId, userId]);

  const roleScenario = await api("/api/onboarding");
  assert.equal(roleScenario.response.status, 200);
  assert.equal(roleScenario.body.scenario.roleName, roleName);
  assert.equal(roleScenario.body.scenario.steps.some((step) => step.id === "section-admin"), false);
  assert.equal(roleScenario.body.scenario.steps.some((step) => step.id === "section-reports"), false);
  const operations = roleScenario.body.scenario.steps.find((step) => step.id === "section-operations");
  assert.match(operations.description, /ОПТ \(создание\)/);
  assert.doesNotMatch(operations.description, /Заправка ВС|удаление/);

  const scenario = roleScenario.body.scenario;
  const firstStep = scenario.steps[0];
  const lastStep = scenario.steps.at(-1);
  const started = await api("/api/onboarding/progress", {
    method: "PUT",
    body: JSON.stringify({
      tourKey: scenario.tourKey,
      version: scenario.version,
      status: "in_progress",
      currentStepId: firstStep.id,
    }),
  });
  assert.equal(started.response.status, 200);

  const prematureCompletion = await api("/api/onboarding/progress", {
    method: "PUT",
    body: JSON.stringify({
      tourKey: scenario.tourKey,
      version: scenario.version,
      status: "completed",
      currentStepId: lastStep.id,
    }),
  });
  assert.equal(prematureCompletion.response.status, 409);

  for (const step of scenario.steps) {
    const saved = await api("/api/onboarding/progress", {
      method: "PUT",
      body: JSON.stringify({
        tourKey: scenario.tourKey,
        version: scenario.version,
        status: "in_progress",
        currentStepId: step.id,
      }),
    });
    assert.equal(saved.response.status, 200);
  }

  const completed = await api("/api/onboarding/progress", {
    method: "PUT",
    body: JSON.stringify({
      tourKey: scenario.tourKey,
      version: scenario.version,
      status: "completed",
      currentStepId: lastStep.id,
    }),
  });
  assert.equal(completed.response.status, 200);
  const completedState = await api("/api/onboarding");
  assert.equal(completedState.body.progress.status, "completed");
  assert.equal(completedState.body.shouldAutoStart, false);

  const staleVersion = await api("/api/onboarding/progress", {
    method: "PUT",
    body: JSON.stringify({
      tourKey: scenario.tourKey,
      version: scenario.version + 1,
      status: "in_progress",
      currentStepId: firstStep.id,
    }),
  });
  assert.equal(staleVersion.response.status, 409);

  const skipped = await api("/api/onboarding/progress", {
    method: "PUT",
    body: JSON.stringify({
      tourKey: scenario.tourKey,
      version: scenario.version,
      status: "skipped",
      currentStepId: firstStep.id,
    }),
  });
  assert.equal(skipped.response.status, 200);
  const skippedState = await api("/api/onboarding");
  assert.equal(skippedState.body.progress.status, "skipped");
  assert.equal(skippedState.body.shouldAutoStart, false);

  const replay = await api("/api/onboarding/progress", {
    method: "PUT",
    body: JSON.stringify({
      tourKey: scenario.tourKey,
      version: scenario.version,
      status: "in_progress",
      currentStepId: firstStep.id,
    }),
  });
  assert.equal(replay.response.status, 200);
  const resumed = await api("/api/onboarding");
  assert.equal(resumed.body.progress.status, "in_progress");
  assert.equal(resumed.body.progress.currentStepId, firstStep.id);
  assert.equal(resumed.body.shouldAutoStart, true);
});
