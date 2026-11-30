import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const baseUrl = process.env.E2E_BASE_URL;
const email = `assistant-${randomUUID()}@example.test`;
const password = randomUUID();
let sessionCookie = "";

async function api(path, init = {}) {
  const headers = new Headers(init.headers);
  if (sessionCookie) headers.set("Cookie", sessionCookie);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(new URL(path, baseUrl), { ...init, headers });
  const body = await response.json().catch(() => null);
  return { response, body };
}

function readEvents(text) {
  return text.split("\n\n").filter(Boolean).map((block) => {
    const event = block.match(/^event: (.+)$/m)?.[1];
    const data = block.match(/^data: (.+)$/m)?.[1];
    return { event, data: data ? JSON.parse(data) : null };
  });
}

async function requestSummary(module) {
  const response = await fetch(new URL("/api/assistant/chat", baseUrl), {
    method: "POST",
    headers: {
      Cookie: sessionCookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ question: `integration test module=${module}` }),
  });
  assert.equal(response.status, 200);
  return readEvents(await response.text());
}

async function setRole(userId, permissions) {
  const name = `assistant-test-${randomUUID()}`;
  const role = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [name, permissions],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [role.rows[0].id, userId]);
}

async function seedSummaryRows(userId) {
  const suffix = randomUUID();
  const supplier = await pool.query(
    "INSERT INTO suppliers (name) VALUES ($1) RETURNING id",
    [`assistant-supplier-${suffix}`],
  );
  const buyer = await pool.query(
    "INSERT INTO customers (name, module) VALUES ($1, 'both') RETURNING id",
    [`assistant-buyer-${suffix}`],
  );
  const warehouse = await pool.query(
    `INSERT INTO warehouses (name, current_balance_tonnes, pvkj_balance_tonnes)
     VALUES ($1, 0, 0) RETURNING id`,
    [`assistant-warehouse-${suffix}`],
  );
  const supplierId = supplier.rows[0].id;
  const buyerId = buyer.rows[0].id;
  const warehouseId = warehouse.rows[0].id;

  await pool.query(
    `INSERT INTO opt (supplier_id, buyer_id, deal_date, quantity_tonnes, sale_amount, profit, deleted_at)
     VALUES ($1, $2, '2026-01-01 10:00:00', 2.5, 1000, 100, NULL),
            ($1, $2, '2026-01-31 23:59:59', 3.5, 2000, 400, NULL),
            ($1, $2, '2026-01-31 12:00:00', 9, 9000, 900, NOW()),
            ($1, $2, '2026-02-01 00:00:00', 50, 50000, 5000, NULL)`,
    [supplierId, buyerId],
  );
  await pool.query(
    `INSERT INTO aircraft_refueling
       (supplier_id, buyer_id, refueling_date, product_type, quantity_tonnes, sale_amount, profit, deleted_at)
     VALUES ($1, $2, '2026-01-01 10:00:00', 'kerosene', 1, 500, 50, NULL),
            ($1, $2, '2026-01-31 23:59:59', 'kerosene', 2, 1500, 250, NULL),
            ($1, $2, '2026-01-31 12:00:00', 'kerosene', 9, 9000, 900, NOW()),
            ($1, $2, '2026-02-01 00:00:00', 'kerosene', 50, 50000, 5000, NULL)`,
    [supplierId, buyerId],
  );
  await pool.query(
    `INSERT INTO refueling_abroad
       (refueling_date, quantity_tonnes, sale_amount_usd, profit_usd, is_draft, deleted_at)
     VALUES ('2026-01-01 10:00:00', 1.25, 500, 50, false, NULL),
            ('2026-01-31 23:59:59', 2.75, 1500, 250, false, NULL),
            ('2026-01-31 12:00:00', 9, 9000, 900, false, NOW()),
            ('2026-01-20 12:00:00', 90, 90000, 9000, true, NULL),
            ('2026-02-01 00:00:00', 50, 50000, 5000, false, NULL)`,
  );
  await pool.query(
    `INSERT INTO cashflow_transactions (transaction_date, category, amount, deleted_at)
     VALUES ('2026-01-01 10:00:00', 'income', 1000, NULL),
            ('2026-01-31 23:59:59', 'expense', -250, NULL),
            ('2026-01-31 12:00:00', 'income', 9000, NOW()),
            ('2026-02-01 00:00:00', 'income', 50000, NULL)`,
  );
  await pool.query(
    `INSERT INTO warehouse_transactions (warehouse_id, transaction_type, quantity_tonnes, transaction_date, deleted_at)
     VALUES ($1, 'receipt', 8, '2026-01-01 10:00:00', NULL),
            ($1, 'issue', -3, '2026-01-31 23:59:59', NULL),
            ($1, 'receipt', 90, '2026-01-31 12:00:00', NOW()),
            ($1, 'receipt', 500, '2026-02-01 00:00:00', NULL)`,
    [warehouseId],
  );

  const scenario = await pool.query(
    "INSERT INTO planning_scenarios (name) VALUES ($1) RETURNING id",
    [`assistant-scenario-${suffix}`],
  );
  await pool.query(
    `INSERT INTO plan_entries (warehouse_id, date, type, volume_tonnes, scenario_id, deleted_at)
     VALUES ($1, '2026-01-01 10:00:00', 'income', 10, NULL, NULL),
            ($1, '2026-01-31 23:59:59', 'expense', -4, NULL, NULL),
            ($1, '2026-01-31 12:00:00', 'income', 90, NULL, NOW()),
            ($1, '2026-01-15 12:00:00', 'income', 500, $2, NULL),
            ($1, '2026-02-01 00:00:00', 'income', 900, NULL, NULL)`,
    [warehouseId, scenario.rows[0].id],
  );
  await pool.query(
    `INSERT INTO budget_income_expense
       (budget_month, sales_volume_tonnes, sales_revenue, total_expenses, net_profit, created_by_id, deleted_at)
     VALUES ('2026-01-01 00:00:00', 10, '3000', '2000', '1000', $1, NULL),
            ('2026-01-15 00:00:00', 90, '9000', '8000', '1000', $1, NOW()),
            ('2026-02-01 00:00:00', 500, '50000', '40000', '10000', $1, NULL)`,
    [userId],
  );
  await pool.query(
    `INSERT INTO exchange_deals
       (deal_date, price_per_ton, weight_ton, actual_weight_ton, is_draft, deleted_at)
     VALUES ('2026-01-01', 1000, 2, 1.5, false, NULL),
            ('2026-01-31', 2000, 3, NULL, true, NULL),
            ('2026-01-31', 9000, 9, NULL, false, NOW()),
            ('2026-02-01', 50000, 50, NULL, false, NULL)`,
  );
}

test("assistant summaries match isolated PostgreSQL fixtures and enforce access", async (t) => {
  t.after(async () => pool.end());

  for (const [path, init] of [
    ["/api/assistant/status", {}],
    ["/api/assistant/chat", { method: "POST", body: JSON.stringify({ question: "Сводка за период" }) }],
    ["/api/analytics/summary?startDate=2026-01-01&endDate=2026-01-31&module=opt", {}],
  ]) {
    const { response } = await api(path, init);
    assert.equal(response.status, 401, `${path} must require authentication`);
  }

  const registration = await fetch(new URL("/api/auth/register", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      firstName: "Assistant",
      lastName: "Test",
    }),
  });
  assert.equal(registration.status, 201);
  sessionCookie = registration.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  assert.ok(sessionCookie, "registration establishes a session for this test process");
  const user = await registration.json();

  await seedSummaryRows(user.id);

  await setRole(user.id, ["reports.view"]);
  const noModuleAccess = await api("/api/assistant/status");
  assert.equal(noModuleAccess.response.status, 200);
  assert.match(noModuleAccess.body.message, /Нет разрешённого раздела аналитики/);
  const deniedChat = await api("/api/assistant/chat", {
    method: "POST",
    body: JSON.stringify({ question: "Сводка за январь" }),
  });
  assert.equal(deniedChat.response.status, 403);

  await setRole(user.id, ["opt.view"]);
  const noReportAccess = await api("/api/assistant/status");
  assert.equal(noReportAccess.response.status, 403);

  await setRole(user.id, ["reports.view", "opt.view"]);
  const optEvents = await requestSummary("opt");
  const optMetrics = optEvents.find((event) => event.event === "sources")?.data.sources[0]?.metrics;
  assert.deepEqual(optMetrics, {
    operationCount: 2,
    totalRevenue: 3000,
    totalProfit: 500,
    totalVolumeTonnes: 6,
    averageMargin: (500 / 3000) * 100,
  });

  const deniedRefueling = await requestSummary("refueling");
  assert.ok(deniedRefueling.some((event) => event.event === "error"));
  assert.equal(deniedRefueling.some((event) => event.event === "sources"), false);

  await setRole(user.id, ["reports.view", "refueling.view"]);
  const refuelingEvents = await requestSummary("refueling");
  const refuelingMetrics = refuelingEvents.find((event) => event.event === "sources")?.data.sources[0]?.metrics;
  assert.deepEqual(refuelingMetrics, {
    operationCount: 2,
    totalRevenue: 2000,
    totalProfit: 300,
    totalVolumeTonnes: 3,
    averageMargin: 15,
  });

  const deniedAbroad = await requestSummary("abroad");
  assert.ok(deniedAbroad.some((event) => event.event === "error"));
  assert.equal(deniedAbroad.some((event) => event.event === "sources"), false);

  await setRole(user.id, ["reports.view", "abroad.view"]);
  const abroadEvents = await requestSummary("abroad");
  const abroadSource = abroadEvents.find((event) => event.event === "sources")?.data.sources[0];
  assert.deepEqual(abroadSource?.metrics, {
    operationCount: 2,
    totalRevenueUsd: 2000,
    totalProfitUsd: 300,
    totalVolumeTonnes: 4,
    averageMargin: 15,
  });
  assert.equal(abroadSource?.title, "Зарубежные заправки");
  assert.equal(abroadSource?.reportUrl, "/abroad");

  const roleCases = [
    {
      module: "cashflow",
      permission: "finance.view",
      expected: { operationCount: 2, inflow: 1000, outflow: 250, netCashflow: 750 },
    },
    {
      module: "warehouse",
      permission: "warehouses.view",
      expected: { operationCount: 2, receivedTonnes: 8, issuedTonnes: 3, netVolumeTonnes: 5 },
    },
    {
      module: "planning",
      permission: "planning.view",
      expected: { operationCount: 2, plannedIncomeTonnes: 10, plannedExpenseTonnes: 4, netPlannedTonnes: 6 },
    },
    {
      module: "budget",
      permission: "budget.view",
      expected: { monthCount: 1, salesVolumeTonnes: 10, totalRevenue: 3000, totalExpenses: 2000, netProfit: 1000 },
    },
  ];
  for (const { module, permission, expected } of roleCases) {
    await setRole(user.id, ["reports.view", permission]);
    const events = await requestSummary(module);
    const metrics = events.find((event) => event.event === "sources")?.data.sources[0]?.metrics;
    assert.deepEqual(metrics, expected, `${module} summary must use the real PostgreSQL aggregates`);
    const forbiddenModule = module === "budget" ? "cashflow" : "budget";
    const deniedEvents = await requestSummary(forbiddenModule);
    assert.ok(deniedEvents.some((event) => event.event === "error"), `${module} role must not query ${forbiddenModule}`);
    assert.equal(deniedEvents.some((event) => event.event === "sources"), false);
  }

  await setRole(user.id, ["reports.view", "exchange-deals.view"]);
  const exchangeEvents = await requestSummary("exchange");
  const exchangeSource = exchangeEvents.find((event) => event.event === "sources")?.data.sources[0];
  assert.deepEqual(exchangeSource?.metrics, {
    operationCount: 1,
    totalVolumeTonnes: 1.5,
    totalAmount: 1500,
    averagePricePerTon: 1000,
  });
  assert.equal(exchangeSource?.title, "Сделки биржи");
  assert.equal(exchangeSource?.reportUrl, "/exchange-deals");

  await setRole(user.id, ["reports.view", "exchange.view"]);
  const deniedExchange = await api("/api/assistant/chat", {
    method: "POST",
    body: JSON.stringify({ question: "integration test module=exchange" }),
  });
  assert.equal(deniedExchange.response.status, 403);
});
