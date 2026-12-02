import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import pg from "pg";

const { Pool } = pg;
const baseUrl = process.env.E2E_BASE_URL;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let sessionCookie = "";

after(async () => {
  await pool.end();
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
    baseIds.push(sourceBaseId, warehouseBaseId);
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

    async function createEntry(scenarioId, volumeTonnes, date, basisId) {
      const entry = await api("/api/planning/entries", {
        method: "POST",
        status: 201,
        body: {
          warehouseId,
          date,
          type: "income",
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
    const entryB = await createEntry(
      scenarioB.id,
      0.54321,
      "2026-10-05T12:00:00.000Z",
    );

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
    assert.deepEqual(
      entriesA.map((entry) => entry.id).sort(),
      [entryA1.id, entryA2.id].sort(),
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

    const routeA = await createRoute(scenarioA.id, entryA1, "05");
    const routeB = await createRoute(scenarioB.id, entryB, "05");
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
    await api(`/api/logistics-plan/routes/${routeA.id}`, {
      method: "PATCH",
      body: { ...routeA, notes: "manual route revised" },
    });
    await waitForAudit(routeA.id, "UPDATE");
    const manualHistory = await api(`/api/audit/logistics_plan_routes/${routeA.id}?limit=10`);
    const manualUpdate = manualHistory.data.find((entry) => entry.operation === "UPDATE");
    assert.ok(manualUpdate?.changedFields?.includes("notes"));
    assert.equal(manualUpdate.oldData.notes, routeA.notes ?? null);
    assert.equal(manualUpdate.newData.notes, "manual route revised");

    const syncA = await syncScenario(scenarioA.id, [entryA1.id, entryA2.id]);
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

    const firstAutoRouteId = generatedRoutes[0].id;
    await api(`/api/planning/entries/${entryA1.id}`, {
      method: "PATCH",
      body: { basisId: sourceBaseId, notes: "auto-resync audit coverage" },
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

    const routeBeforeDensityId = generatedRoutes[0].id;
    await api(`/api/logistics-plan/sync/${syncA.id}/confirm-density`, {
      method: "POST",
      body: { averageDensity: 0.9 },
    });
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
          entry.entityId === routeBeforeDensityId &&
          entry.entityMeta?.__auditNote?.includes("0.800 → 0.900"),
      ),
      "density recalculation records both the retired route and the changed setting",
    );

    const routesBeforeResync = generatedRoutes.map((route) => route.id);
    await syncScenario(scenarioA.id, [entryA1.id, entryA2.id], 200);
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
    await api("/api/logistics-plan/sync/cancel", {
      method: "POST",
      body: {
        periodFrom: "2026-10-01",
        periodTo: "2026-10-31",
        scenarioId: scenarioB.id,
      },
    });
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
    await api(`/api/logistics-plan/routes/${routeA.id}`, { method: "DELETE" });
    await waitForAudit(routeA.id, "DELETE");
    const deletedManualHistory = await api(`/api/audit/logistics_plan_routes/${routeA.id}?limit=10`);
    assert.ok(
      deletedManualHistory.data.some((entry) => entry.operation === "DELETE"),
      "manually deleting a route is retained in history",
    );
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
