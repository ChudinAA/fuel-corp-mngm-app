import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import pg from "pg";

const { Pool } = pg;
const baseUrl = process.env.E2E_BASE_URL;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const sseConnections = new Set();
let sessionCookie = "";

after(async () => {
  await Promise.all([...sseConnections].map((connection) => connection.close()));
  await pool.end();
});

test("allocations, volumes, comments and tags retain their scenario and month on CRUD and copy", async () => {
  await login();
  const warehouseId = (await pool.query(
    `INSERT INTO warehouses (name, current_balance_tonnes, average_cost_per_tonne, pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
     VALUES ($1, 0, 0, 0, 0) RETURNING id`, [`scoped-crud-${randomUUID()}`],
  )).rows[0].id;
  const supplierId = (await pool.query("INSERT INTO suppliers (name) VALUES ($1) RETURNING id", [`scoped-${randomUUID()}`])).rows[0].id;
  const scopes = [{ id: null, from: "2027-01-01", to: "2027-01-31" }];
  for (const [name, from, to] of [
    ["A", "2027-01-01", "2027-01-31"], ["B", "2027-01-01", "2027-01-31"], ["Next", "2027-02-01", "2027-02-28"],
  ]) {
    const row = await api("/api/planning/scenarios", {
      method: "POST", status: 201, body: { name: `${name}-${randomUUID()}`, periodFrom: from, periodTo: to },
    });
    scopes.push({ id: row.id, from, to });
  }
  for (const [index, scope] of scopes.entries()) {
    const volumeTonnes = String(index + 1);
    scope.allocation = await api("/api/planning/allocations", {
      method: "POST", status: 201,
      body: { warehouseId, date: `${scope.to}T23:30:00.000Z`, volumeTonnes, scenarioId: scope.id },
    });
    scope.top = await api("/api/planning/top-level-volumes", {
      method: "POST", status: 201,
      body: { warehouseId, supplierId, type: "income", periodFrom: scope.from, periodTo: scope.to, volumeTonnes, scenarioId: scope.id },
    });
    await api("/api/planning/allocated-volumes", {
      method: "POST", status: 201,
      body: { supplierId, periodFrom: scope.from, periodTo: scope.to, volumeTonnes, scenarioId: scope.id },
    });
    scope.comment = await api("/api/planning/comments", {
      method: "POST", status: 201,
      body: { entityType: "planning_resource", entityId: supplierId, fieldKey: "allocatedVolume",
        periodFrom: scope.from, periodTo: scope.to, scenarioId: scope.id, text: `comment-${index}` },
    });
    scope.tag = await api("/api/planning/warehouse-tags", {
      method: "POST", status: 201,
      body: { warehouseId, type: "custom", label: `tag-${index}`, scenarioId: scope.id },
    });
  }
  async function assertScope(scope, index) {
    const scenario = scope.id ? `&scenarioId=${scope.id}` : "";
    const period = `periodFrom=${scope.from}&periodTo=${scope.to}${scenario}`;
    const allocations = await api(`/api/planning/allocations?warehouseId=${warehouseId}&dateFrom=${scope.from}&dateTo=${scope.to}${scenario}`);
    assert.deepEqual(allocations.map((row) => row.id), [scope.allocation.id]);
    const top = await api(`/api/planning/top-level-volumes?supplierId=${supplierId}&${period}`);
    assert.deepEqual(top.map((row) => row.id), [scope.top.id]);
    const allocated = await api(`/api/planning/allocated-volumes?${period}`);
    assert.equal(Number(allocated.find((row) => row.supplierId === supplierId).volumeTonnes), index + 1);
    const comments = await api(`/api/planning/comments?entityType=planning_resource&entityId=${supplierId}&fieldKey=allocatedVolume&${period}`);
    assert.deepEqual(comments.map((row) => row.id), [scope.comment.id]);
    const tags = await api(`/api/planning/warehouse-tags?warehouseId=${warehouseId}${scenario}`);
    assert.deepEqual(tags.map((row) => row.id), [scope.tag.id]);
  }
  for (const [index, scope] of scopes.entries()) await assertScope(scope, index);
  const selected = scopes[1];
  for (const [endpoint, id] of [["allocations", selected.allocation.id], ["top-level-volumes", selected.top.id]]) {
    await api(`/api/planning/${endpoint}/${id}`, { method: "PATCH", body: { notes: "only selected scenario" } });
    await api(`/api/planning/${endpoint}/${id}`, { method: "PATCH", status: 400, body: { scenarioId: scopes[2].id } });
    const wrongDate = endpoint === "allocations" ? { date: "2027-02-01" } : { periodFrom: "2027-02-01", periodTo: "2027-02-28" };
    await api(`/api/planning/${endpoint}/${id}`, { method: "PATCH", status: 400, body: wrongDate });
  }
  const updatedComment = await api(`/api/planning/comments/${selected.comment.id}`, {
    method: "PATCH", body: { text: "updated", scenarioId: scopes[2].id, periodFrom: scopes[3].from },
  });
  assert.equal(updatedComment.scenarioId, selected.id);
  assert.equal(updatedComment.periodFrom.slice(0, 10), selected.from);
  const copy = await api("/api/planning/scenarios", {
    method: "POST", status: 201,
    body: { name: `copy-${randomUUID()}`, cloneFrom: selected.id, periodFrom: selected.from, periodTo: selected.to },
  });
  const copiedAllocs = await api(`/api/planning/allocations?warehouseId=${warehouseId}&dateFrom=${selected.from}&dateTo=${selected.to}&scenarioId=${copy.id}`);
  assert.equal(copiedAllocs.length, 1);
  assert.equal(Number(copiedAllocs[0].volumeTonnes), 2);
  const copiedTags = await api(`/api/planning/warehouse-tags?warehouseId=${warehouseId}&scenarioId=${copy.id}`);
  assert.deepEqual(copiedTags.map((row) => row.label), ["tag-1"]);
  const copiedComments = await api(`/api/planning/comments?entityType=planning_resource&entityId=${supplierId}&fieldKey=allocatedVolume&periodFrom=${selected.from}&periodTo=${selected.to}&scenarioId=${copy.id}`);
  assert.deepEqual(copiedComments.map((row) => row.text), ["updated"]);
  await api("/api/planning/scenarios", {
    method: "POST", status: 400,
    body: { name: `invalid-copy-${randomUUID()}`, cloneFrom: selected.id, periodFrom: scopes[3].from, periodTo: scopes[3].to },
  });
  for (const [endpoint, id] of [
    ["allocations", selected.allocation.id], ["top-level-volumes", selected.top.id],
    ["comments", selected.comment.id], ["warehouse-tags", selected.tag.id],
  ]) await api(`/api/planning/${endpoint}/${id}`, { method: "DELETE" });
  await assertScope(scopes[0], 0);
  await assertScope(scopes[2], 2);
  await assertScope(scopes[3], 3);
  const summary = await api("/api/audit/planning?limit=100");
  assert.ok(summary.data.some((row) => row.entityType === "free_volume_allocations"));
});

test("legacy scenarios are admin-only soft deletes and disappear from every month", async () => {
  assert.ok(baseUrl, "E2E_BASE_URL is required");
  await login();
  const user = (await pool.query(
    "SELECT id, role_id FROM users WHERE lower(email) = lower($1)",
    [process.env.E2E_ADMIN_EMAIL],
  )).rows[0];
  assert.ok(user, "could not find the isolated administrator");

  const warehouseId = (await pool.query(
    `INSERT INTO warehouses
       (name, current_balance_tonnes, average_cost_per_tonne,
        pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
     VALUES ($1, 0, 0, 0, 0) RETURNING id`,
    [`legacy-scenario-${randomUUID()}`],
  )).rows[0].id;
  const legacy = (await pool.query(
    `INSERT INTO planning_scenarios (name, created_by_id)
     VALUES ($1, $2) RETURNING id, name`,
    [`Legacy ${randomUUID()}`, user.id],
  )).rows[0];
  const planEntry = (await pool.query(
    `INSERT INTO plan_entries
       (warehouse_id, date, type, volume_tonnes, scenario_id, created_by_id)
     VALUES ($1, '2031-06-15', 'income', 12.34567, $2, $3) RETURNING id`,
    [warehouseId, legacy.id, user.id],
  )).rows[0];
  const comment = (await pool.query(
    `INSERT INTO planning_comments
       (entity_type, entity_id, field_key, scenario_id, user_id, text)
     VALUES ('plan_entry', $1, 'notes', $2, $3, $4) RETURNING id`,
    [planEntry.id, legacy.id, user.id, `legacy-comment-${randomUUID()}`],
  )).rows[0];

  const monthlyToDelete = await api("/api/planning/scenarios", {
    method: "POST",
    status: 201,
    body: {
      name: `Monthly deletion ${randomUUID()}`,
      periodFrom: "2031-06-01",
      periodTo: "2031-06-30",
    },
  });
  const monthlyToKeep = await api("/api/planning/scenarios", {
    method: "POST",
    status: 201,
    body: {
      name: `Monthly keep ${randomUUID()}`,
      periodFrom: "2031-06-01",
      periodTo: "2031-06-30",
    },
  });
  const monthlyRows = (periodFrom, periodTo) =>
    api(`/api/planning/scenarios?periodFrom=${periodFrom}&periodTo=${periodTo}`);
  assert.ok((await monthlyRows("2031-06-01", "2031-06-30")).some((row) => row.id === legacy.id));
  assert.ok((await monthlyRows("2031-07-01", "2031-07-31")).some((row) => row.id === legacy.id));

  const role = (await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`legacy-scenario-user-${randomUUID()}`, ["planning-monthly.view", "planning.allocate"]],
  )).rows[0];
  try {
    await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [role.id, user.id]);
    await api(`/api/planning/scenarios/${legacy.id}`, { method: "DELETE", status: 403 });
    await api(`/api/planning/scenarios/${monthlyToDelete.id}`, { method: "DELETE" });
    const monthlyDeleted = await pool.query(
      "SELECT deleted_at, deleted_by_id FROM planning_scenarios WHERE id = $1",
      [monthlyToDelete.id],
    );
    assert.ok(monthlyDeleted.rows[0].deleted_at, "monthly scenario deletion should keep its existing soft-delete behavior");
  } finally {
    await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [user.role_id, user.id]);
    await pool.query("DELETE FROM roles WHERE id = $1", [role.id]);
  }

  await api(`/api/planning/scenarios/${legacy.id}`, { method: "DELETE" });
  for (const [from, to] of [
    ["2031-06-01", "2031-06-30"],
    ["2031-07-01", "2031-07-31"],
    ["2032-01-01", "2032-01-31"],
  ]) {
    const rows = await monthlyRows(from, to);
    assert.ok(!rows.some((row) => row.id === legacy.id), `deleted legacy scenario returned for ${from}`);
  }
  const remainingMonthly = await monthlyRows("2031-06-01", "2031-06-30");
  assert.ok(remainingMonthly.some((row) => row.id === monthlyToKeep.id), "deleting legacy data affected a monthly scenario");

  const retained = await pool.query(
    `SELECT
       s.deleted_at AS scenario_deleted_at, s.deleted_by_id,
       p.id AS plan_entry_id, c.id AS comment_id
     FROM planning_scenarios s
     LEFT JOIN plan_entries p ON p.scenario_id = s.id
     LEFT JOIN planning_comments c ON c.scenario_id = s.id
     WHERE s.id = $1`,
    [legacy.id],
  );
  assert.equal(retained.rows[0].deleted_by_id, user.id);
  assert.ok(retained.rows[0].scenario_deleted_at);
  assert.equal(retained.rows[0].plan_entry_id, planEntry.id);
  assert.equal(retained.rows[0].comment_id, comment.id);

  let audit;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    audit = (await pool.query(
      `SELECT id, operation, old_data, user_id, created_at
       FROM audit_log
       WHERE entity_type = 'planning_scenarios' AND entity_id = $1 AND operation = 'DELETE'
       ORDER BY created_at DESC LIMIT 1`,
      [legacy.id],
    )).rows[0];
    if (audit) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(audit, "legacy scenario deletion should be audited");
  assert.equal(audit.operation, "DELETE");
  assert.equal(audit.user_id, user.id);
  assert.ok(audit.created_at, "audit entry should record when the scenario was deleted");
  assert.equal(audit.old_data.name, legacy.name);

  const rollback = await api(`/api/audit/rollback/${audit.id}`, { method: "POST" });
  assert.equal(rollback.success, true, `the deleted legacy scenario should be recoverable: ${rollback.message}`);
  const restored = await pool.query(
    "SELECT deleted_at, deleted_by_id FROM planning_scenarios WHERE id = $1",
    [legacy.id],
  );
  assert.equal(restored.rows[0].deleted_at, null);
  assert.equal(restored.rows[0].deleted_by_id, null);
  for (const [from, to] of [
    ["2031-06-01", "2031-06-30"],
    ["2031-07-01", "2031-07-31"],
    ["2032-01-01", "2032-01-31"],
  ]) {
    const rows = await monthlyRows(from, to);
    assert.ok(rows.some((row) => row.id === legacy.id), `restored scenario was not returned for ${from}`);
  }
  const restoreAudit = await pool.query(
    `SELECT user_id, created_at FROM audit_log
     WHERE entity_type = 'planning_scenarios' AND entity_id = $1 AND operation = 'RESTORE'
     ORDER BY created_at DESC LIMIT 1`,
    [legacy.id],
  );
  assert.equal(restoreAudit.rows[0]?.user_id, user.id);
  assert.ok(restoreAudit.rows[0]?.created_at, "scenario restoration should also be audited");
});

async function api(path, { method = "GET", body, status = 200 } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: {
      Cookie: sessionCookie,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  assert.equal(
    response.status,
    status,
    `${method} ${path}: expected ${status}, received ${response.status}: ${text}`,
  );
  return data;
}

async function openSse(clientId) {
  const response = await fetch(
    new URL(`/api/warehouses/sse/events?clientId=${encodeURIComponent(clientId)}`, baseUrl),
    { headers: { Cookie: sessionCookie } },
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /text\/event-stream/);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const bufferedEvents = [];
  const waiters = [];
  let buffer = "";
  let closed = false;

  function dispatch(event) {
    const waiterIndex = waiters.findIndex(
      (waiter) => waiter.name === event.name && waiter.predicate(event.data),
    );
    if (waiterIndex === -1) {
      bufferedEvents.push(event);
      return;
    }
    const [waiter] = waiters.splice(waiterIndex, 1);
    clearTimeout(waiter.timer);
    waiter.resolve(event);
  }

  function parseBlock(block) {
    let name = "message";
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) name = line.slice(6).trim();
      if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length) dispatch({ name, data: JSON.parse(dataLines.join("\n")) });
  }

  async function pump() {
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        while (true) {
          const boundary = buffer.match(/\r?\n\r?\n/);
          if (!boundary || boundary.index === undefined) break;
          parseBlock(buffer.slice(0, boundary.index));
          buffer = buffer.slice(boundary.index + boundary[0].length);
        }
      }
    } catch (error) {
      if (!closed) {
        for (const waiter of waiters.splice(0)) {
          clearTimeout(waiter.timer);
          waiter.reject(error);
        }
      }
    }
  }

  const connection = {
    waitFor(name, predicate = () => true, timeoutMs = 5_000) {
      const bufferedIndex = bufferedEvents.findIndex(
        (event) => event.name === name && predicate(event.data),
      );
      if (bufferedIndex !== -1) return Promise.resolve(bufferedEvents.splice(bufferedIndex, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = {
          name,
          predicate,
          resolve,
          reject,
          timer: setTimeout(() => {
            const index = waiters.indexOf(waiter);
            if (index !== -1) waiters.splice(index, 1);
            reject(new Error(`Timed out waiting for SSE event "${name}".`));
          }, timeoutMs),
        };
        waiters.push(waiter);
      });
    },
    hasEvent(name, predicate = () => true) {
      return bufferedEvents.some((event) => event.name === name && predicate(event.data));
    },
    async close() {
      if (closed) return;
      closed = true;
      for (const waiter of waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error("SSE connection closed."));
      }
      await reader.cancel().catch(() => undefined);
      sseConnections.delete(connection);
    },
  };
  sseConnections.add(connection);
  void pump();
  await connection.waitFor("message", (data) => data.type === "connected");
  return connection;
}

async function login() {
  const loginRequest = () =>
    fetch(new URL("/api/auth/login", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.E2E_ADMIN_EMAIL,
      password: process.env.E2E_ADMIN_PASSWORD,
    }),
  });
  let response = await loginRequest();
  if (response.status === 401) {
    const registration = await fetch(new URL("/api/auth/register", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: process.env.E2E_ADMIN_EMAIL,
        password: process.env.E2E_ADMIN_PASSWORD,
        confirmPassword: process.env.E2E_ADMIN_PASSWORD,
        firstName: "Critical",
        lastName: "Flow",
      }),
    });
    const registrationText = await registration.text();
    assert.equal(registration.status, 201, `registration failed: ${registrationText}`);
    response = await loginRequest();
  }
  assert.equal(response.status, 200);
  sessionCookie = response.headers.get("set-cookie")?.split(";", 1)[0] || "";
  assert.ok(sessionCookie);
}

test("planning balance reads use current warehouse stock without rewriting saved entries", async () => {
  await login();

  const warehouseId = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0, 0, 0, 0)
       RETURNING id`,
      [`balance-projection-${randomUUID()}`],
    )
  ).rows[0].id;
  const scenarioA = await api("/api/planning/scenarios", {
    method: "POST",
    status: 201,
    body: {
      name: `Balance projection A ${randomUUID()}`,
      periodFrom: "2027-01-01",
      periodTo: "2027-01-31",
    },
  });
  const scenarioB = await api("/api/planning/scenarios", {
    method: "POST",
    status: 201,
    body: {
      name: `Balance projection B ${randomUUID()}`,
      periodFrom: "2027-01-01",
      periodTo: "2027-01-31",
    },
  });

  async function createEntry({
    type,
    volumeTonnes,
    day,
    scenarioId = null,
    balanceAfterTonnes,
    isManualBalance,
  }) {
    return api("/api/planning/entries", {
      method: "POST",
      status: 201,
      body: {
        warehouseId,
        date: `2027-01-${day}T12:00:00.000Z`,
        type,
        volumeTonnes,
        scenarioId,
        ...(balanceAfterTonnes !== undefined ? { balanceAfterTonnes } : {}),
        ...(isManualBalance !== undefined ? { isManualBalance } : {}),
      },
    });
  }

  const mainIncome = await createEntry({ type: "income", volumeTonnes: 10, day: "01" });
  const mainExpense = await createEntry({ type: "expense", volumeTonnes: 4, day: "02" });
  const removedEntry = await createEntry({ type: "income", volumeTonnes: 100, day: "03" });
  await api(`/api/planning/entries/${removedEntry.id}`, { method: "DELETE" });
  const scenarioEntry = await createEntry({
    type: "income",
    volumeTonnes: 7,
    day: "01",
    scenarioId: scenarioA.id,
  });
  const manualEntry = await createEntry({
    type: "income",
    volumeTonnes: 1,
    day: "01",
    scenarioId: scenarioB.id,
    balanceAfterTonnes: "50",
    isManualBalance: true,
  });
  const afterManualEntry = await createEntry({
    type: "expense",
    volumeTonnes: 2,
    day: "02",
    scenarioId: scenarioB.id,
  });

  await pool.query(
    "UPDATE warehouses SET current_balance_tonnes = $1 WHERE id = $2",
    ["100.00000", warehouseId],
  );

  const mainEntries = await api(
    `/api/planning/entries?warehouseId=${warehouseId}&dateFrom=2027-01-01&dateTo=2027-01-31`,
  );
  assert.deepEqual(
    mainEntries.map((entry) => [entry.id, entry.balanceAfterTonnes]),
    [
      [mainIncome.id, "110.00000"],
      [mainExpense.id, "106.00000"],
    ],
  );
  assert.ok(!mainEntries.some((entry) => entry.id === removedEntry.id));

  const mainSummary = (await api(
    "/api/planning/summary/warehouses?periodFrom=2027-01-01&periodTo=2027-01-31",
  )).find((row) => row.warehouseId === warehouseId);
  assert.equal(mainSummary.plannedIncomeTonnes, "10.00000");
  assert.equal(mainSummary.plannedExpenseTonnes, "4.00000");
  assert.equal(mainSummary.balancePlanTonnes, "106.00000");
  assert.equal(mainSummary.balanceFactTonnes, "100.00000");

  const scenarioSummary = (await api(
    `/api/planning/summary/warehouses?periodFrom=2027-01-01&periodTo=2027-01-31&scenarioId=${scenarioA.id}`,
  )).find((row) => row.warehouseId === warehouseId);
  const scenarioEntries = await api(
    `/api/planning/entries?warehouseId=${warehouseId}&dateFrom=2027-01-01&dateTo=2027-01-31&scenarioId=${scenarioA.id}`,
  );
  assert.deepEqual(
    scenarioEntries.map((entry) => [entry.id, entry.balanceAfterTonnes]),
    [[scenarioEntry.id, "107.00000"]],
  );
  assert.equal(scenarioSummary.balancePlanTonnes, "107.00000");
  const manualScenarioEntries = await api(
    `/api/planning/entries?warehouseId=${warehouseId}&dateFrom=2027-01-01&dateTo=2027-01-31&scenarioId=${scenarioB.id}`,
  );
  assert.deepEqual(
    manualScenarioEntries.map((entry) => [entry.id, entry.balanceAfterTonnes]),
    [
      [manualEntry.id, "50.00000"],
      [afterManualEntry.id, "48.00000"],
    ],
  );

  const persistedExpense = await pool.query(
    "SELECT balance_after_tonnes FROM plan_entries WHERE id = $1",
    [mainExpense.id],
  );
  assert.equal(
    persistedExpense.rows[0].balance_after_tonnes,
    "6.00000",
    "reading a projection must not rewrite stored plan entries",
  );
});

test("monthly plans and logistics routes stay isolated by scenario and tonnes", async () => {
  assert.ok(baseUrl, "E2E_BASE_URL is required");
  await login();

  let warehouseId;
  const scenarioIds = [];
  const planEntryIds = [];
  const routeIds = [];
  const syncIds = [];
  const baseIds = [];
  const carrierIds = [];
  const transportUnitIds = [];
  const deliveryCostIds = [];
  const routeCounterpartyId = randomUUID();

  try {
    warehouseId = (
      await pool.query(
        `INSERT INTO warehouses
           (name, current_balance_tonnes, average_cost_per_tonne,
            pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
         VALUES ($1, 0, 0, 0, 0)
         RETURNING id`,
        [`planning-logistics-${randomUUID()}`],
      )
    ).rows[0].id;
    const sourceBaseId = (
      await pool.query(
        "INSERT INTO bases (name, base_type) VALUES ($1, 'wholesale') RETURNING id",
        [`planning-logistics-source-${randomUUID()}`],
      )
    ).rows[0].id;
    const warehouseBaseId = (
      await pool.query(
        "INSERT INTO bases (name, base_type) VALUES ($1, 'wholesale') RETURNING id",
        [`planning-logistics-destination-${randomUUID()}`],
      )
    ).rows[0].id;
    const customerBaseId = (
      await pool.query(
        "INSERT INTO bases (name, base_type) VALUES ($1, 'wholesale') RETURNING id",
        [`planning-logistics-customer-${randomUUID()}`],
      )
    ).rows[0].id;
    baseIds.push(sourceBaseId, warehouseBaseId, customerBaseId);
    await pool.query(
      "INSERT INTO warehouse_bases (warehouse_id, base_id) VALUES ($1, $2)",
      [warehouseId, warehouseBaseId],
    );
    const carrierId = (
      await pool.query(
        "INSERT INTO logistics_carriers (name) VALUES ($1) RETURNING id",
        [`planning-logistics-carrier-${randomUUID()}`],
      )
    ).rows[0].id;
    carrierIds.push(carrierId);
    transportUnitIds.push(
      (
        await pool.query(
          `INSERT INTO logistics_transport_units (carrier_id, trailer_capacity_m3, is_active)
           VALUES ($1, 10, true) RETURNING id`,
          [carrierId],
        )
      ).rows[0].id,
    );
    const deliveryCostId = (
      await pool.query(
        `INSERT INTO delivery_cost
           (carrier_id, from_entity_type, from_entity_id, from_location,
            to_entity_type, to_entity_id, to_location, cost_per_tonne, transit_days, priority, is_active)
         VALUES ($1, 'base', $2, 'Regression source',
                 'base', $3, 'Regression destination', 1, 1, 1, true)
         RETURNING id`,
        [carrierId, sourceBaseId, warehouseBaseId],
      )
    ).rows[0].id;
    deliveryCostIds.push(deliveryCostId);
    const expenseDeliveryCostId = (
      await pool.query(
        `INSERT INTO delivery_cost
           (carrier_id, from_entity_type, from_entity_id, from_location,
            to_entity_type, to_entity_id, to_location, cost_per_tonne, transit_days, priority, is_active)
         VALUES ($1, 'base', $2, 'Regression warehouse',
                 'base', $3, 'Regression customer', 1, 1, 1, true)
         RETURNING id`,
        [carrierId, warehouseBaseId, customerBaseId],
      )
    ).rows[0].id;
    deliveryCostIds.push(expenseDeliveryCostId);

    const scenarioA = await api("/api/planning/scenarios", {
      method: "POST",
      status: 201,
      body: {
        name: `Regression A ${randomUUID()}`,
        periodFrom: "2026-10-01",
        periodTo: "2026-10-31",
      },
    });
    const scenarioB = await api("/api/planning/scenarios", {
      method: "POST",
      status: 201,
      body: {
        name: `Regression B ${randomUUID()}`,
        periodFrom: "2026-10-01",
        periodTo: "2026-10-31",
      },
    });
    scenarioIds.push(scenarioA.id, scenarioB.id);

    async function createEntry(
      scenarioId,
      volumeTonnes,
      date,
      basisId,
      type = "income",
      counterpartyId = routeCounterpartyId,
    ) {
      const entry = await api("/api/planning/entries", {
        method: "POST",
        status: 201,
        body: {
          warehouseId,
          date,
          type,
          counterpartyId,
          volumeTonnes,
          scenarioId,
          ...(basisId ? { basisId } : {}),
        },
      });
      planEntryIds.push(entry.id);
      return entry;
    }

    const entryA1 = await createEntry(
      scenarioA.id,
      0.12345,
      "2026-10-05T12:00:00.000Z",
      sourceBaseId,
    );
    const entryA2 = await createEntry(
      scenarioA.id,
      0.02345,
      "2026-10-08T12:00:00.000Z",
    );
    const entryAWithoutSupplier = await createEntry(
      scenarioA.id,
      0.3,
      "2026-10-15T12:00:00.000Z",
      sourceBaseId,
      "income",
      null,
    );
    const entryAWithoutCustomer = await createEntry(
      scenarioA.id,
      0.4,
      "2026-10-22T12:00:00.000Z",
      customerBaseId,
      "expense",
      null,
    );
    const entryB = await createEntry(
      scenarioB.id,
      0.54321,
      "2026-10-05T12:00:00.000Z",
    );
    const mainEntry = await createEntry(null, "1.25", "2026-10-31T23:59:59.000Z");
    const nextMonthEntry = await createEntry(null, "7.5", "2026-11-01T12:00:00.000Z");
    const priorMonthEntry = await createEntry(null, "8.5", "2026-09-30T23:59:59.000Z");
    const balances = await pool.query(
      "SELECT id, balance_after_tonnes FROM plan_entries WHERE id = ANY($1::uuid[])",
      [[entryA1.id, entryA2.id, entryB.id, mainEntry.id, nextMonthEntry.id, priorMonthEntry.id]],
    );
    const byId = new Map(balances.rows.map((row) => [row.id, Number(row.balance_after_tonnes)]));
    assert.equal(byId.get(entryA2.id), 0.1469, "scenario B must not change scenario A's balance");
    assert.equal(byId.get(entryB.id), 0.54321);
    assert.equal(byId.get(mainEntry.id), 1.25, "main scenario must not include alternative or adjacent-month balances");
    assert.equal(byId.get(nextMonthEntry.id), 7.5);
    assert.equal(byId.get(priorMonthEntry.id), 8.5);
    await api(`/api/planning/entries/${entryA1.id}`, {
      method: "PATCH", status: 400, body: { scenarioId: scenarioB.id },
    });
    await api(`/api/planning/entries/${entryA1.id}`, {
      method: "PATCH", status: 400, body: { date: "2026-11-01" },
    });
    await api("/api/logistics-plan/sync", {
      method: "POST", status: 400,
      body: { scenarioId: scenarioA.id, periodFrom: "2026-11-01", periodTo: "2026-11-30" },
    });
    assert.deepEqual(
      await api("/api/logistics-plan/sync/preflight", {
        method: "POST",
        body: { scenarioId: scenarioA.id, periodFrom: "2026-10-01", periodTo: "2026-10-31" },
      }),
      { withoutCustomer: 1, withoutSupplier: 1 },
      "preflight counts missing customers and suppliers in the selected scenario",
    );
    await api(`/api/planning/entries/${entryA1.id}`, {
      method: "PATCH", body: { notes: "isolation audit update" },
    });
    const cloned = await api("/api/planning/scenarios", {
      method: "POST", status: 201,
      body: { name: `Clone ${randomUUID()}`, cloneFrom: null, periodFrom: "2026-10-01", periodTo: "2026-10-31" },
    });
    scenarioIds.push(cloned.id);
    const clonedRows = await pool.query("SELECT * FROM plan_entries WHERE scenario_id = $1", [cloned.id]);
    planEntryIds.push(...clonedRows.rows.map((row) => row.id));
    assert.equal(clonedRows.rowCount, 1, "copy only the selected month, including the last day's late entry");
    assert.equal(Number(clonedRows.rows[0].volume_tonnes), 1.25);

    const entryQuery = (scenarioId) => {
      const params = new URLSearchParams({
        warehouseId,
        dateFrom: "2026-10-01",
        dateTo: "2026-10-31",
      });
      if (scenarioId) params.set("scenarioId", scenarioId);
      return `/api/planning/entries?${params}`;
    };
    const entriesA = await api(entryQuery(scenarioA.id));
    const entriesB = await api(entryQuery(scenarioB.id));
    const mainEntries = await api(entryQuery(null));
    assert.deepEqual(mainEntries.map((entry) => entry.id), [mainEntry.id]);
    assert.deepEqual(
      entriesA.map((entry) => entry.id).sort(),
      [
        entryA1.id,
        entryA2.id,
        entryAWithoutSupplier.id,
        entryAWithoutCustomer.id,
      ].sort(),
    );
    assert.deepEqual(entriesB.map((entry) => entry.id), [entryB.id]);
    assert.equal(Number(entriesA.find((entry) => entry.id === entryA1.id).volumeTonnes), 0.12345);
    assert.equal(Number(entriesB[0].volumeTonnes), 0.54321);

    async function createRoute(scenarioId, entry, day) {
      const route = await api("/api/logistics-plan/routes", {
        method: "POST",
        status: 201,
        body: {
          type: "route",
          status: "manual",
          scenarioId,
          planEntryId: entry.id,
          fromEntityType: "base",
          fromEntityName: "Regression origin",
          toEntityType: "warehouse",
          toEntityId: warehouseId,
          toEntityName: "Regression warehouse",
          dateStart: `2026-10-${day}T08:00:00.000Z`,
          dateEnd: `2026-10-${day}T12:00:00.000Z`,
          periodFrom: "2026-10-01T00:00:00.000Z",
          periodTo: "2026-10-31T23:59:59.999Z",
        },
      });
      routeIds.push(route.id);
      return route;
    }

    async function assertRouteMutationPublishesEvent(mutate) {
      const connection = await openSse(`logistics-route-observer-${randomUUID()}`);
      try {
        const result = await mutate();
        const event = await connection.waitFor(
          "entity_changed",
          (data) => data.entity === "logistics-plan",
        );
        assert.deepEqual(event.data, { entity: "logistics-plan" });
        return result;
      } finally {
        await connection.close();
      }
    }

    const routeA = await assertRouteMutationPublishesEvent(() =>
      createRoute(scenarioA.id, entryA1, "05"),
    );
    const routeB = await createRoute(scenarioB.id, entryB, "05");
    const failureObserver = await openSse(`logistics-route-failure-observer-${randomUUID()}`);
    try {
      await api("/api/logistics-plan/routes", {
        method: "POST",
        status: 400,
        body: { status: "manual" },
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(
        failureObserver.hasEvent("entity_changed", (data) => data.entity === "logistics-plan"),
        false,
        "invalid route creation must not publish a logistics-plan event",
      );
      await api(`/api/logistics-plan/routes/${randomUUID()}`, {
        method: "PATCH",
        status: 404,
        body: { notes: "missing route" },
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(
        failureObserver.hasEvent("entity_changed", (data) => data.entity === "logistics-plan"),
        false,
        "updating a missing route must not publish a logistics-plan event",
      );
      await api("/api/logistics-plan/sync", {
        method: "POST",
        status: 400,
        body: {
          scenarioId: scenarioA.id,
          periodFrom: "2026-10-01",
          periodTo: "2026-10-30",
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(
        failureObserver.hasEvent("entity_changed", (data) => data.entity === "logistics-plan"),
        false,
        "a rejected logistics-plan launch must not publish an event",
      );
    } finally {
      await failureObserver.close();
    }
    const routeQuery = (scenarioId) => {
      const params = new URLSearchParams({
        periodFrom: "2026-10-01T00:00:00.000Z",
        periodTo: "2026-10-31T23:59:59.999Z",
      });
      if (scenarioId) params.set("scenarioId", scenarioId);
      return `/api/logistics-plan/routes?${params}`;
    };
    async function syncScenario(scenarioId, expectedEntryIds, expectedStatus = 201) {
      const sync = await api("/api/logistics-plan/sync", {
        method: "POST",
        status: expectedStatus,
        body: {
          scenarioId,
          periodFrom: "2026-10-01",
          periodTo: "2026-10-31",
          averageDensity: 0.8,
        },
      });
      syncIds.push(sync.id);
      assert.equal(sync.scenarioId, scenarioId);
      assert.deepEqual(
        sync.snapshotData.map((entry) => entry.id).sort(),
        expectedEntryIds.sort(),
      );
      assert.ok(
        sync.snapshotData.every((entry) => entry.scenarioId === scenarioId),
        "monthly logistics snapshot contains only its selected scenario",
      );
      return sync;
    }

    async function waitForAudit(entityId, operation) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const result = await pool.query(
          `SELECT id FROM audit_log
           WHERE entity_type = 'logistics_plan_routes' AND entity_id = $1 AND operation = $2
           LIMIT 1`,
          [entityId, operation],
        );
        if (result.rows.length) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.fail(`Timed out waiting for ${operation} audit entry for route ${entityId}`);
    }

    await waitForAudit(routeA.id, "CREATE");
    await waitForAudit(routeB.id, "CREATE");
    await assertRouteMutationPublishesEvent(() =>
      api(`/api/logistics-plan/routes/${routeA.id}`, {
        method: "PATCH",
        body: { ...routeA, notes: "manual route revised" },
      }),
    );
    await waitForAudit(routeA.id, "UPDATE");
    const manualHistory = await api(`/api/audit/logistics_plan_routes/${routeA.id}?limit=10`);
    const manualUpdate = manualHistory.data.find((entry) => entry.operation === "UPDATE");
    assert.ok(manualUpdate?.changedFields?.includes("notes"));
    assert.equal(manualUpdate.oldData.notes, routeA.notes ?? null);
    assert.equal(manualUpdate.newData.notes, "manual route revised");

    const syncA = await assertRouteMutationPublishesEvent(() =>
      syncScenario(scenarioA.id, [
        entryA1.id,
        entryA2.id,
        entryAWithoutSupplier.id,
        entryAWithoutCustomer.id,
      ]),
    );
    assert.equal(syncA.stats.created, 1, "auto-assignment creates a route from the selected scenario");
    let generatedRoutes = (
      await pool.query(
        "SELECT id FROM logistics_plan_routes WHERE sync_id = $1 AND status = 'auto'",
        [syncA.id],
      )
    ).rows;
    routeIds.push(...generatedRoutes.map((row) => row.id));
    assert.equal(generatedRoutes.length, 1);
    const auditQuery = (scenarioId) => {
      const params = new URLSearchParams({
        limit: "100",
        periodFrom: "2026-10-01",
        periodTo: "2026-10-31",
      });
      if (scenarioId !== undefined) params.set("scenarioId", scenarioId ?? "");
      return `/api/audit/logistics_plan_routes?${params}`;
    };
    const auditA = await api(auditQuery(scenarioA.id));
    const generatedAudit = auditA.data.find(
      (entry) => entry.entityId === generatedRoutes[0].id && entry.operation === "CREATE",
    );
    assert.ok(generatedAudit, "auto-generated routes are included in history");
    assert.equal(generatedAudit.newData.scenarioId, scenarioA.id);
    assert.equal(generatedAudit.entityMeta[scenarioA.id], scenarioA.name);
    assert.ok(generatedAudit.userId, "history identifies the user who launched the plan");
    assert.ok(generatedAudit.userName, "history shows the launcher's name");
    assert.ok(
      auditA.data.every((entry) => entry.entityId !== routeB.id),
      "scenario filtering does not mix another scenario's route history",
    );
    const unassignedBeforeCounterparties = await api(
      `/api/logistics-plan/routes/unassigned?periodFrom=2026-10-01&periodTo=2026-10-31&scenarioId=${scenarioA.id}`,
    );
    assert.deepEqual(
      unassignedBeforeCounterparties.map((row) => row.id),
      [entryA2.id],
      "entries without a counterparty are not exposed as unassigned demands",
    );

    async function waitForAutoRouteForEntry(entryId) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const result = await pool.query(
          `SELECT id FROM logistics_plan_routes
           WHERE sync_id = $1 AND plan_entry_id = $2 AND status = 'auto' AND deleted_at IS NULL`,
          [syncA.id, entryId],
        );
        if (result.rows.length) {
          routeIds.push(...result.rows.map((row) => row.id));
          return result.rows[0];
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.fail(`Timed out waiting for auto route for plan entry ${entryId}`);
    }

    for (const entry of [entryAWithoutSupplier, entryAWithoutCustomer]) {
      await api(`/api/planning/entries/${entry.id}`, {
        method: "PATCH",
        body: { counterpartyId: routeCounterpartyId },
      });
      const route = await waitForAutoRouteForEntry(entry.id);
      await waitForAudit(route.id, "CREATE");
    }
    const activeAfterCounterparties = await pool.query(
      `SELECT plan_entry_id FROM logistics_plan_routes
       WHERE sync_id = $1 AND status = 'auto' AND deleted_at IS NULL`,
      [syncA.id],
    );
    assert.ok(activeAfterCounterparties.rows.some((row) => row.plan_entry_id === entryAWithoutSupplier.id));
    assert.ok(activeAfterCounterparties.rows.some((row) => row.plan_entry_id === entryAWithoutCustomer.id));
    const snapshotAfterCounterparties = await api(
      "/api/logistics-plan/sync/status?periodFrom=2026-10-01&periodTo=2026-10-31",
    );
    assert.ok(
      snapshotAfterCounterparties.sync.snapshotData
        .filter((row) => [entryAWithoutSupplier.id, entryAWithoutCustomer.id].includes(row.id))
        .every((row) => row.counterpartyId === routeCounterpartyId),
      "adding counterparties refreshes the active snapshot as well as generating routes",
    );

    const firstAutoRouteId = generatedRoutes[0].id;
    await api(`/api/planning/entries/${entryA1.id}`, {
      method: "PATCH",
      body: { basisId: sourceBaseId, notes: "auto-resync audit coverage", volumeTonnes: "0.22345" },
    });
    await waitForAudit(firstAutoRouteId, "DELETE");
    let autoResyncedRoutes = [];
    for (let attempt = 0; attempt < 40; attempt++) {
      autoResyncedRoutes = (
        await pool.query(
          `SELECT id FROM logistics_plan_routes
           WHERE sync_id = $1 AND status = 'auto' AND deleted_at IS NULL`,
          [syncA.id],
        )
      ).rows;
      if (autoResyncedRoutes.some((route) => route.id !== firstAutoRouteId)) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(
      autoResyncedRoutes.some((route) => route.id !== firstAutoRouteId),
      "editing a plan entry triggers an isolated logistics auto-resync",
    );
    generatedRoutes = autoResyncedRoutes;
    await waitForAudit(generatedRoutes[0].id, "CREATE");
    const entryResyncAudit = await api(auditQuery(scenarioA.id));
    assert.ok(
      entryResyncAudit.data.some(
        (entry) => entry.entityId === firstAutoRouteId && entry.operation === "DELETE",
      ),
      "auto-resync records the retired route",
    );
    const activeASnapshot = await api("/api/logistics-plan/sync/status?periodFrom=2026-10-01&periodTo=2026-10-31");
    assert.equal(Number(activeASnapshot.sync.snapshotData.find((row) => row.id === entryA1.id).volumeTonnes), 0.22345);
    assert.ok(activeASnapshot.sync.snapshotData.every((row) => row.scenarioId === scenarioA.id));

    const routesBeforeDensityIds = new Set(generatedRoutes.map((route) => route.id));
    const triggerSuffix = randomUUID().replaceAll("-", "");
    const triggerName = `fail_density_routes_${triggerSuffix}`;
    const functionName = `fail_density_insert_${triggerSuffix}`;
    await pool.query(
      `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         IF NEW.sync_id = '${syncA.id}'::uuid AND NEW.status = 'auto' THEN
           RAISE EXCEPTION 'forced density recalculation failure';
         END IF;
         RETURN NEW;
       END;
       $$`,
    );
    const rollbackObserver = await openSse(`logistics-density-rollback-${randomUUID()}`);
    try {
      await pool.query(
        `CREATE TRIGGER ${triggerName}
         BEFORE INSERT ON logistics_plan_routes
         FOR EACH ROW EXECUTE FUNCTION ${functionName}()`,
      );
      await api(`/api/logistics-plan/sync/${syncA.id}/confirm-density`, {
        method: "POST",
        status: 500,
        body: { averageDensity: 0.9 },
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(
        rollbackObserver.hasEvent("entity_changed", (data) => data.entity === "logistics-plan"),
        false,
        "a rolled-back density recalculation must not publish a logistics-plan event",
      );
      const unchangedDensity = await api(
        "/api/logistics-plan/sync/status?periodFrom=2026-10-01&periodTo=2026-10-31",
      );
      assert.equal(Number(unchangedDensity.sync.averageDensity), 0.8);
    } finally {
      await rollbackObserver.close();
      await pool.query(`DROP TRIGGER IF EXISTS ${triggerName} ON logistics_plan_routes`);
      await pool.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
    }

    await assertRouteMutationPublishesEvent(() =>
      api(`/api/logistics-plan/sync/${syncA.id}/confirm-density`, {
        method: "POST",
        body: { averageDensity: 0.9 },
      }),
    );
    generatedRoutes = (
      await pool.query(
        "SELECT id FROM logistics_plan_routes WHERE sync_id = $1 AND status = 'auto' AND deleted_at IS NULL",
        [syncA.id],
      )
    ).rows;
    const densityAudit = await api(auditQuery(scenarioA.id));
    assert.ok(
      densityAudit.data.some(
        (entry) =>
          entry.operation === "DELETE" &&
          routesBeforeDensityIds.has(entry.entityId),
      ),
      "density recalculation retires the routes it recalculated",
    );
    const densitySyncStatus = await api(
      "/api/logistics-plan/sync/status?periodFrom=2026-10-01&periodTo=2026-10-31",
    );
    assert.equal(Number(densitySyncStatus.sync.averageDensity), 0.9);
    assert.equal(generatedRoutes.length, routesBeforeDensityIds.size);

    const routesBeforeResync = generatedRoutes.map((route) => route.id);
    await assertRouteMutationPublishesEvent(() =>
      syncScenario(scenarioA.id, [
        entryA1.id,
        entryA2.id,
        entryAWithoutSupplier.id,
        entryAWithoutCustomer.id,
      ], 200),
    );
    generatedRoutes = (
      await pool.query(
        "SELECT id FROM logistics_plan_routes WHERE sync_id = $1 AND status = 'auto' AND deleted_at IS NULL",
        [syncA.id],
      )
    ).rows;
    const resyncAudit = await api(auditQuery(scenarioA.id));
    assert.ok(
      resyncAudit.data.some(
        (entry) => entry.operation === "DELETE" && routesBeforeResync.includes(entry.entityId),
      ),
      "re-sync records deletion of previously generated routes",
    );
    assert.deepEqual(
      (await api(routeQuery(null)).then((rows) => rows.map((row) => row.id))).sort(),
      [routeA.id, ...generatedRoutes.map((row) => row.id)].sort(),
      "the active plan exposes only the first scenario's routes",
    );
    const unassignedA = await api(
      `/api/logistics-plan/routes/unassigned?periodFrom=2026-10-01&periodTo=2026-10-31&scenarioId=${scenarioA.id}`,
    );
    assert.deepEqual(
      unassignedA.map((row) => row.id),
      [entryA2.id],
      "only this scenario's unassigned plan entry is shown",
    );

    await syncScenario(scenarioB.id, [entryB.id]);
    assert.deepEqual(
      await api(routeQuery(null)).then((rows) => rows.map((row) => row.id)),
      [routeB.id],
      "launching the second scenario replaces the first scenario in logistics",
    );
    const resynced = await api("/api/logistics-plan/sync", {
      method: "POST",
      body: { scenarioId: scenarioB.id, periodFrom: "2026-10-01", periodTo: "2026-10-31" },
    });
    assert.deepEqual(resynced.snapshotData.map((entry) => entry.id), [entryB.id]);
    const novemberSync = await api("/api/logistics-plan/sync", {
      method: "POST", status: 201,
      body: { scenarioId: null, periodFrom: "2026-11-01", periodTo: "2026-11-30" },
    });
    syncIds.push(novemberSync.id);
    assert.deepEqual(novemberSync.snapshotData.map((entry) => entry.id), [nextMonthEntry.id]);
    await assertRouteMutationPublishesEvent(() =>
      api("/api/logistics-plan/sync/cancel", {
        method: "POST",
        body: {
          periodFrom: "2026-10-01",
          periodTo: "2026-10-31",
          scenarioId: scenarioB.id,
        },
      }),
    );
    await waitForAudit(routeB.id, "DELETE");
    const cancelledRoute = await pool.query(
      "SELECT deleted_at FROM logistics_plan_routes WHERE id = $1",
      [routeB.id],
    );
    assert.ok(cancelledRoute.rows[0]?.deleted_at, "cancelling hides the selected scenario's manual route");
    const auditB = await api(auditQuery(scenarioB.id));
    assert.ok(
      auditB.data.some((entry) => entry.entityId === routeB.id && entry.operation === "DELETE"),
      "cancelling a logistics plan records the affected routes",
    );
    await assertRouteMutationPublishesEvent(() =>
      api(`/api/logistics-plan/routes/${routeA.id}`, { method: "DELETE" }),
    );
    await waitForAudit(routeA.id, "DELETE");
    const deletedManualHistory = await api(`/api/audit/logistics_plan_routes/${routeA.id}?limit=10`);
    assert.ok(
      deletedManualHistory.data.some((entry) => entry.operation === "DELETE"),
      "manually deleting a route is retained in history",
    );
    const novemberStatus = await api("/api/logistics-plan/sync/status?periodFrom=2026-11-01&periodTo=2026-11-30");
    assert.equal(novemberStatus.sync.id, novemberSync.id, "cancellation must not affect the adjacent month");
    await api(`/api/planning/entries/${entryA2.id}`, { method: "DELETE" });
    assert.deepEqual(
      (await api(entryQuery(scenarioA.id))).map((row) => row.id).sort(),
      [entryA1.id, entryAWithoutSupplier.id, entryAWithoutCustomer.id].sort(),
    );
    assert.equal((await api(entryQuery(scenarioB.id))).length, 1);
    const auditDeadline = Date.now() + 5000;
    let auditRows;
    do {
      auditRows = (await pool.query(
        "SELECT * FROM audit_log WHERE entity_id = $1 AND operation = 'UPDATE'", [entryA1.id],
      )).rows;
      if (auditRows.length) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < auditDeadline);
    const notesAudit = auditRows.filter((row) => row.new_data?.notes === "isolation audit update");
    assert.equal(notesAudit.length, 1, "a partial update must produce one audit record");
    assert.equal(notesAudit[0].entity_meta.__planningScenario, scenarioA.name);
    assert.equal(notesAudit[0].entity_meta.__planningMonth, "2026-10");
    assert.equal(notesAudit[0].old_data.scenarioId, scenarioA.id);
    assert.equal(notesAudit[0].new_data.scenarioId, scenarioA.id);
    assert.ok(notesAudit[0].user_id);
    assert.deepEqual(notesAudit[0].changed_fields, ["notes"]);
  } finally {
    if (syncIds.length) {
      const generated = await pool.query(
        "SELECT id FROM logistics_plan_routes WHERE sync_id = ANY($1::uuid[])",
        [syncIds],
      );
      routeIds.push(...generated.rows.map((row) => row.id));
    }
    if (routeIds.length) {
      await pool.query(
        "DELETE FROM logistics_plan_comments WHERE route_id = ANY($1::uuid[])",
        [routeIds],
      );
      await pool.query(
        "DELETE FROM audit_log WHERE entity_type = 'logistics_plan_routes' AND entity_id = ANY($1::uuid[])",
        [routeIds],
      );
      await pool.query(
        "DELETE FROM logistics_plan_routes WHERE id = ANY($1::uuid[])",
        [routeIds],
      );
    }
    if (syncIds.length) {
      await pool.query(
        "DELETE FROM logistics_plan_notifications WHERE sync_id = ANY($1::uuid[])",
        [syncIds],
      );
      await pool.query(
        "DELETE FROM logistics_monthly_syncs WHERE id = ANY($1::uuid[])",
        [syncIds],
      );
    }
    if (planEntryIds.length) {
      await pool.query(
        "DELETE FROM audit_log WHERE entity_id = ANY($1::uuid[])",
        [planEntryIds],
      );
      await pool.query("DELETE FROM plan_entries WHERE id = ANY($1::uuid[])", [
        planEntryIds,
      ]);
    }
    if (scenarioIds.length) {
      for (const table of ["warehouse_supply_tags", "planning_comments", "free_volume_allocations", "supplier_allocated_volumes", "planning_top_level_volumes"]) {
        await pool.query(`DELETE FROM ${table} WHERE scenario_id = ANY($1::uuid[])`, [scenarioIds]);
      }
      await pool.query(
        "DELETE FROM audit_log WHERE entity_id = ANY($1::uuid[])",
        [scenarioIds],
      );
      await pool.query(
        "DELETE FROM planning_scenarios WHERE id = ANY($1::uuid[])",
        [scenarioIds],
      );
    }
    if (warehouseId) {
      if (deliveryCostIds.length) {
        await pool.query("DELETE FROM delivery_cost WHERE id = ANY($1::uuid[])", [deliveryCostIds]);
      }
      if (transportUnitIds.length) {
        await pool.query("DELETE FROM logistics_transport_units WHERE id = ANY($1::uuid[])", [transportUnitIds]);
      }
      if (carrierIds.length) {
        await pool.query("DELETE FROM logistics_carriers WHERE id = ANY($1::uuid[])", [carrierIds]);
      }
      await pool.query("DELETE FROM warehouses WHERE id = $1", [warehouseId]);
    }
    if (baseIds.length) {
      await pool.query("DELETE FROM bases WHERE id = ANY($1::uuid[])", [baseIds]);
    }
  }
});
