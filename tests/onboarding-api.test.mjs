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
let planningRoleId = null;
let scopedRoleId = null;
let outsideRoleId = null;
let peerUserId = null;
let outsideUserId = null;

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
    for (const id of [peerUserId, outsideUserId]) {
      if (id) {
        await pool.query("DELETE FROM onboarding_progress WHERE user_id = $1", [id]);
        await pool.query("DELETE FROM users WHERE id = $1", [id]);
      }
    }
    if (temporaryRoleId) {
      await pool.query("DELETE FROM roles WHERE id = $1", [temporaryRoleId]);
    }
    if (planningRoleId) await pool.query("DELETE FROM roles WHERE id = $1", [planningRoleId]);
    if (scopedRoleId) await pool.query("DELETE FROM roles WHERE id = $1", [scopedRoleId]);
    if (outsideRoleId) await pool.query("DELETE FROM roles WHERE id = $1", [outsideRoleId]);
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

  const roleScenarios = await api("/api/admin/onboarding/scenarios");
  assert.equal(roleScenarios.response.status, 200);
  assert.ok(roleScenarios.body.some((scenario) => scenario.roleId === temporaryRoleId));
  const temporaryRoleScenario = roleScenarios.body.find((scenario) => scenario.roleId === temporaryRoleId);
  assert.deepEqual(temporaryRoleScenario.rolePermissions, ["opt.view", "opt.create"]);
  const editorCatalog = await api("/api/admin/onboarding/editor-catalog");
  assert.equal(editorCatalog.response.status, 200);
  const operationsTarget = editorCatalog.body.targets.find((target) => target.label === "Операции");
  assert.ok(operationsTarget);
  assert.equal(operationsTarget.permissions.some((permission) => permission.label === "ОПТ"), true);
  assert.equal(editorCatalog.body.targets.some((target) => target.target === "body"), false);
  const invalidScenario = await api(`/api/admin/onboarding/scenarios/${temporaryRoleId}`, {
    method: "PUT",
    body: JSON.stringify({
      title: "Некорректный",
      intro: "Тест",
      steps: [{ id: "bad", target: "body", title: "Шаг", description: "Текст" }],
    }),
  });
  assert.equal(invalidScenario.response.status, 400);
  const removedTargetScenario = await api(`/api/admin/onboarding/scenarios/${temporaryRoleId}`, {
    method: "PUT",
    body: JSON.stringify({
      title: "Недоступная цель",
      intro: "Сценарий для проверки",
      steps: [{
        id: "removed",
        target: '[data-tour="removed-section"]',
        title: "Раздел",
        description: "Старый селектор.",
      }],
    }),
  });
  assert.equal(removedTargetScenario.response.status, 400);
  const mismatchedPermissionScenario = await api(`/api/admin/onboarding/scenarios/${temporaryRoleId}`, {
    method: "PUT",
    body: JSON.stringify({
      title: "Чужое условие",
      intro: "Сценарий для проверки",
      steps: [{
        id: "wrong-permission",
        target: '[data-tour="group-operations"]',
        title: "Операции",
        description: "Старое условие доступа.",
        requiredPermissions: ["reports.view"],
      }],
    }),
  });
  assert.equal(mismatchedPermissionScenario.response.status, 400);
  const ungatedSectionScenario = await api(`/api/admin/onboarding/scenarios/${temporaryRoleId}`, {
    method: "PUT",
    body: JSON.stringify({
      title: "Раздел без фильтра",
      intro: "Сценарий для проверки",
      steps: [{
        id: "ungated-section",
        target: '[data-tour="group-operations"]',
        title: "Операции",
        description: "Раздел без права.",
      }],
    }),
  });
  assert.equal(ungatedSectionScenario.response.status, 400);
  const savedScenario = await api(`/api/admin/onboarding/scenarios/${temporaryRoleId}`, {
    method: "PUT",
    body: JSON.stringify({
      title: "Обучение тестовой роли",
      intro: "Сценарий для проверки",
      steps: [
        { id: "home", target: '[data-tour="dashboard-link"]', title: "Главная", description: "Начните отсюда." },
        { id: "opt-step", target: '[data-tour="group-operations"]', title: "Операции", description: "Раздел ОПТ.", requiredPermissions: ["opt.view", "refueling.view"] },
      ],
    }),
  });
  assert.equal(savedScenario.response.status, 200);
  assert.equal(savedScenario.body.version, 1);
  const savedScenarioAgain = await api(`/api/admin/onboarding/scenarios/${temporaryRoleId}`, {
    method: "PUT",
    body: JSON.stringify({
      title: "Обучение тестовой роли",
      intro: "Сценарий для проверки",
      steps: [
        { id: "home", target: '[data-tour="dashboard-link"]', title: "Главная", description: "Начните отсюда." },
        { id: "opt-step", target: '[data-tour="group-operations"]', title: "Операции", description: "Раздел ОПТ.", requiredPermissions: ["opt.view", "refueling.view"] },
      ],
    }),
  });
  assert.equal(savedScenarioAgain.body.version, 2);
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [temporaryRoleId, userId]);

  const roleScenario = await api("/api/onboarding");
  assert.equal(roleScenario.response.status, 200);
  assert.equal(roleScenario.body.scenario.roleName, roleName);
  assert.equal(roleScenario.body.scenario.title, "Обучение тестовой роли");
  assert.equal(roleScenario.body.scenario.version, 2);
  assert.equal(roleScenario.body.scenario.steps.some((step) => step.id === "opt-step"), true);

  const scenario = roleScenario.body.scenario;
  const accessSignature = roleScenario.body.accessSignature;
  const firstStep = scenario.steps[0];
  const lastStep = scenario.steps.at(-1);
  const started = await api("/api/onboarding/progress", {
    method: "PUT",
    body: JSON.stringify({
      tourKey: scenario.tourKey,
      version: scenario.version,
      accessSignature,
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
      accessSignature,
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
        accessSignature,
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
      accessSignature,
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
      accessSignature,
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
      accessSignature,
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
      accessSignature,
      status: "in_progress",
      currentStepId: firstStep.id,
    }),
  });
  assert.equal(replay.response.status, 200);
  const resumed = await api("/api/onboarding");
  assert.equal(resumed.body.progress.status, "in_progress");
  assert.equal(resumed.body.progress.currentStepId, firstStep.id);
  assert.equal(resumed.body.shouldAutoStart, true);

  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [originalRoleId, userId]);
  const rolePermissionsChanged = await api(`/api/roles/${temporaryRoleId}`, {
    method: "PATCH",
    body: JSON.stringify({ permissions: ["reports.view"] }),
  });
  assert.equal(rolePermissionsChanged.response.status, 200);
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [temporaryRoleId, userId]);
  const changedAccess = await api("/api/onboarding");
  assert.equal(changedAccess.response.status, 200);
  assert.notEqual(changedAccess.body.accessSignature, accessSignature);
  assert.equal(changedAccess.body.progress, null);
  assert.equal(changedAccess.body.shouldAutoStart, true);
  assert.equal(changedAccess.body.scenario.steps.some((step) => step.id === "opt-step"), false);

  const staleAccessProgress = await api("/api/onboarding/progress", {
    method: "PUT",
    body: JSON.stringify({
      tourKey: scenario.tourKey,
      version: scenario.version,
      accessSignature,
      status: "in_progress",
      currentStepId: firstStep.id,
    }),
  });
  assert.equal(staleAccessProgress.response.status, 409);

  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [originalRoleId, userId]);
  const permissionsRestored = await api(`/api/roles/${temporaryRoleId}`, {
    method: "PATCH",
    body: JSON.stringify({ permissions: ["opt.view", "refueling.view"] }),
  });
  assert.equal(permissionsRestored.response.status, 200);
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [temporaryRoleId, userId]);
  const restoredAccess = await api("/api/onboarding");
  assert.notEqual(restoredAccess.body.accessSignature, accessSignature);
  assert.equal(restoredAccess.body.progress, null);
  assert.equal(restoredAccess.body.shouldAutoStart, true);
  assert.equal(restoredAccess.body.scenario.steps.some((step) => step.id === "opt-step"), true);

  const planningRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`role-planning-pages-${randomUUID()}`, ["planning.view"]],
  );
  planningRoleId = planningRole.rows[0].id;
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [planningRoleId, userId]);

  const legacyMonthly = await api("/api/planning/resources");
  const legacyBudget = await api("/api/budget");
  const legacyLogistics = await api("/api/logistics-plan/transport-units");
  assert.equal(legacyMonthly.response.status, 200, "legacy planning.view lost monthly page access");
  assert.equal(legacyBudget.response.status, 200, "legacy planning.view lost BDR page access");
  assert.equal(legacyLogistics.response.status, 200, "legacy planning.view lost logistics page access");

  await pool.query("UPDATE roles SET permissions = $1 WHERE id = $2", [["planning-monthly.view"], planningRoleId]);
  assert.equal((await api("/api/planning/resources")).response.status, 200);
  assert.equal((await api("/api/logistics-plan/transport-units")).response.status, 403);
  assert.equal((await api("/api/budget")).response.status, 403);

  await pool.query("UPDATE roles SET permissions = $1 WHERE id = $2", [["planning-logistics.view"], planningRoleId]);
  assert.equal((await api("/api/planning/scenarios")).response.status, 200, "the shared scenario list should work for logistics");
  assert.equal((await api("/api/logistics-plan/transport-units")).response.status, 200);
  assert.equal((await api("/api/planning/resources")).response.status, 403);
  assert.equal((await api("/api/budget")).response.status, 403);

  await pool.query("UPDATE roles SET permissions = $1 WHERE id = $2", [["budget.view"], planningRoleId]);
  assert.equal((await api("/api/budget")).response.status, 200);
  assert.equal((await api("/api/planning/resources")).response.status, 403);
  assert.equal((await api("/api/logistics-plan/transport-units")).response.status, 403);

  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [originalRoleId, userId]);
  const planningPermissionsSaved = await api(`/api/roles/${planningRoleId}`, {
    method: "PATCH",
    body: JSON.stringify({
      permissions: [
        "planning.view",
        "planning.create",
        "planning.edit",
        "planning.delete",
        "planning.allocate",
        "planning.confirm-density",
        "budget.create",
        "budget.edit",
        "budget.delete",
      ],
    }),
  });
  assert.equal(planningPermissionsSaved.response.status, 200);
  assert.deepEqual(
    [...planningPermissionsSaved.body.permissions].sort(),
    [
      "planning-monthly.view",
      "budget.view",
      "planning-logistics.view",
      "planning.create",
      "planning.edit",
      "planning.delete",
      "planning.allocate",
      "planning.confirm-density",
      "budget.create",
      "budget.edit",
      "budget.delete",
    ].sort(),
    "saving an old role should expand its legacy page permission without losing action rights",
  );

  const scopedRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`role-onboarding-scope-${randomUUID()}`, ["admin.view"]],
  );
  scopedRoleId = scopedRole.rows[0].id;
  const outsideRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`role-onboarding-outside-${randomUUID()}`, ["opt.view"]],
  );
  outsideRoleId = outsideRole.rows[0].id;
  const peer = await pool.query(
    `INSERT INTO users (email, password, first_name, last_name, role_id, is_active)
     VALUES ($1, 'test-only', 'Peer', 'Onboarding', $2, true) RETURNING id`,
    [`onboarding-peer-${randomUUID()}@example.test`, scopedRoleId],
  );
  peerUserId = peer.rows[0].id;
  const outside = await pool.query(
    `INSERT INTO users (email, password, first_name, last_name, role_id, is_active)
     VALUES ($1, 'test-only', 'Outside', 'Onboarding', $2, true) RETURNING id`,
    [`onboarding-outside-${randomUUID()}@example.test`, outsideRoleId],
  );
  outsideUserId = outside.rows[0].id;
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [outsideRoleId, userId]);
  const unauthorizedSummary = await api("/api/admin/onboarding/progress");
  assert.equal(unauthorizedSummary.response.status, 403);
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [scopedRoleId, userId]);

  const scopedOnboarding = await api("/api/onboarding");
  assert.equal(scopedOnboarding.response.status, 200);
  const ownProgressVersion = scopedOnboarding.body.scenario.version;
  const ownProgressSignature = scopedOnboarding.body.accessSignature;
  await pool.query(
    `INSERT INTO onboarding_progress
      (user_id, tour_key, version, access_signature, status, current_step_id, completed_at, updated_at)
     VALUES ($1, $2, $3, $4, 'in_progress', $5, NULL, NOW())`,
    [userId, scopedOnboarding.body.scenario.tourKey, ownProgressVersion, ownProgressSignature, scopedOnboarding.body.scenario.steps[0].id],
  );

  const peerOldProgress = await pool.query(
    `INSERT INTO onboarding_progress
      (user_id, tour_key, version, access_signature, status, completed_at, updated_at)
     VALUES ($1, $2, $3, $4, 'completed', NOW(), NOW())`,
    [peerUserId, scopedOnboarding.body.scenario.tourKey, ownProgressVersion - 1, ownProgressSignature],
  );
  assert.equal(peerOldProgress.rowCount, 1);
  await pool.query(
    `INSERT INTO onboarding_progress
      (user_id, tour_key, version, access_signature, status, completed_at, updated_at)
     VALUES ($1, $2, $3, $4, 'completed', NOW(), NOW())`,
    [peerUserId, scopedOnboarding.body.scenario.tourKey, ownProgressVersion, "0123456789abcdef0123456789abcdef"],
  );

  const scopedSummary = await api("/api/admin/onboarding/progress");
  assert.equal(scopedSummary.response.status, 200);
  assert.equal(scopedSummary.body.some((employee) => employee.userId === outsideUserId), false);
  assert.equal(scopedSummary.body.find((employee) => employee.userId === peerUserId).status, "not_started");

  await pool.query(
    `INSERT INTO onboarding_progress
      (user_id, tour_key, version, access_signature, status, completed_at, updated_at)
     VALUES ($1, $2, $3, $4, 'completed', NOW(), NOW())`,
    [peerUserId, scopedOnboarding.body.scenario.tourKey, ownProgressVersion, ownProgressSignature],
  );
  const currentSummary = await api("/api/admin/onboarding/progress");
  assert.equal(currentSummary.body.find((employee) => employee.userId === peerUserId).status, "completed");
  assert.equal(currentSummary.body.find((employee) => employee.userId === userId).status, "in_progress");

  const attemptedOtherUserRead = await api(`/api/onboarding?userId=${peerUserId}`);
  assert.equal(attemptedOtherUserRead.response.status, 200);
  assert.equal(attemptedOtherUserRead.body.progress.status, "in_progress");
  assert.equal("userId" in attemptedOtherUserRead.body, false);
});
