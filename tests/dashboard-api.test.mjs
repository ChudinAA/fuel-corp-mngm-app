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

async function api(path, init = {}) {
  const headers = new Headers(init.headers);
  if (sessionCookie) headers.set("Cookie", sessionCookie);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(new URL(path, baseUrl), { ...init, headers });
  const body = await response.json().catch(() => null);
  return { response, body };
}

test("dashboard configurations and templates remain personal and permission-filtered", async (t) => {
  t.after(async () => pool.end());
  const anonymous = await fetch(new URL("/api/dashboard/configuration", baseUrl));
  assert.equal(anonymous.status, 401);

  const registration = await fetch(new URL("/api/auth/register", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      firstName: "Dashboard",
      lastName: "Test",
    }),
  });
  assert.equal(registration.status, 201);
  const registeredUser = await registration.json();
  sessionCookie = registration.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  assert.ok(sessionCookie);
  const customMetricRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-custom-metrics-${randomUUID()}`, [
      "opt.view",
      "refueling.view",
      "warehouses.view",
      "exchange-deals.view",
      "exchange-advances.view",
      "transportation.view",
      "planning.view",
      "planning-monthly.view",
      "abroad.view",
      "movement.view",
      "budget.view",
      "prices.view",
      "counterparties.view",
      "delivery.view",
      "lik-refueling.view",
      "lik-movement.view",
      "equipment.view",
    ]],
  );
  const sharedDashboardRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-shared-${randomUUID()}`, ["refueling.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [customMetricRole.rows[0].id, registeredUser.id]);

  const testSuffix = randomUUID();
  await pool.query(
    `INSERT INTO widget_definitions
       (widget_key, name, category, required_permissions, is_active)
     VALUES ('test_w_0', 'Unsupported test widget', 'test', '[]'::jsonb, true)
     ON CONFLICT (widget_key) DO UPDATE SET is_active = true`,
  );
  await pool.query(
    `INSERT INTO widget_definitions (widget_key, name, category, required_permissions, is_active)
     VALUES
       ('opt_stats', 'Сделки ОПТ за период', 'statistics', '["opt.view"]'::jsonb, true),
       ('refueling_stats', 'Заправки ВС за период', 'statistics', '["refueling.view"]'::jsonb, true),
       ('profit_month', 'Прибыль за период', 'statistics', '["opt.view","refueling.view"]'::jsonb, true),
       ('recent_operations', 'Последние операции', 'operations', '["opt.view","refueling.view","movement.view"]'::jsonb, true)
     ON CONFLICT (widget_key) DO NOTHING`,
  );
  const bases = await pool.query(
    "INSERT INTO bases (name, base_type) VALUES ($1, 'wholesale'), ($2, 'wholesale') RETURNING id, name",
    [`dashboard-base-a-${testSuffix}`, `dashboard-base-b-${testSuffix}`],
  );
  const supplier = await pool.query(
    "INSERT INTO suppliers (name) VALUES ($1) RETURNING id, name",
    [`dashboard-supplier-${testSuffix}`],
  );
  const buyer = await pool.query(
    "INSERT INTO customers (name, module) VALUES ($1, 'wholesale') RETURNING id, name",
    [`dashboard-buyer-${testSuffix}`],
  );
  const secondPriceSupplier = await pool.query(
    "INSERT INTO suppliers (name) VALUES ($1) RETURNING id, name",
    [`dashboard-price-supplier-secondary-${testSuffix}`],
  );
  const secondPriceBuyer = await pool.query(
    "INSERT INTO customers (name, module) VALUES ($1, 'wholesale') RETURNING id, name",
    [`dashboard-price-buyer-secondary-${testSuffix}`],
  );
  await pool.query(
    `INSERT INTO opt (supplier_id, buyer_id, deal_date, basis_id, quantity_tonnes, sale_amount, profit)
     VALUES ($1, $2, '2026-01-15', $3, 1, 100, 10),
            ($1, $2, '2026-01-20', $4, 3, 300, 90)`,
    [supplier.rows[0].id, buyer.rows[0].id, bases.rows[0].id, bases.rows[1].id],
  );
  await pool.query(
    `INSERT INTO opt (supplier_id, buyer_id, deal_date, basis_id, quantity_tonnes, sale_amount, profit)
     VALUES ($1, $2, '2025-12-15', $3, 0.5, 50, 5),
            ($1, $2, '2025-12-20', $4, 0, 0, 0)`,
    [supplier.rows[0].id, buyer.rows[0].id, bases.rows[0].id, bases.rows[1].id],
  );
  await pool.query(
    `INSERT INTO aircraft_refueling
       (refueling_date, product_type, supplier_id, buyer_id, basis_id, quantity_tonnes, sale_amount, profit, is_draft)
     VALUES ('2026-01-15', 'diesel', $1, $2, $3, 2, 200, 20, false),
            ('2025-12-15', 'diesel', $1, $2, $3, 1, 100, 10, false)`,
    [supplier.rows[0].id, buyer.rows[0].id, bases.rows[0].id],
  );
  const warehouseRows = await pool.query(
    `INSERT INTO warehouses
       (name, current_balance_tonnes, pvkj_balance_tonnes, equipment_type, is_active)
     VALUES ($1, 12.5, 1.25, 'common', true),
            ($2, 100, 0, 'common', false),
            ($3, 3, 4, 'lik', true),
            ($4, 30, 40, 'lik', true),
            ($5, 50, 60, 'lik', false)
     RETURNING id, name`,
    [
      `dashboard-warehouse-active-${testSuffix}`,
      `dashboard-warehouse-inactive-${testSuffix}`,
      `dashboard-warehouse-allowed-lik-${testSuffix}`,
      `dashboard-warehouse-restricted-lik-${testSuffix}`,
      `dashboard-warehouse-inactive-lik-${testSuffix}`,
    ],
  );
  await pool.query(
    `INSERT INTO warehouse_bases (warehouse_id, base_id)
     VALUES ($1, $2), ($1, $3), ($4, $2)`,
    [warehouseRows.rows[0].id, bases.rows[0].id, bases.rows[1].id, warehouseRows.rows[2].id],
  );
  const hiddenAirport = await pool.query(
    "INSERT INTO bases (name, base_type) VALUES ($1, 'wholesale') RETURNING id, name",
    [`dashboard-hidden-base-${testSuffix}`],
  );
  await pool.query(
    "INSERT INTO warehouse_bases (warehouse_id, base_id) VALUES ($1, $2)",
    [warehouseRows.rows[3].id, hiddenAirport.rows[0].id],
  );
  await pool.query(
    `INSERT INTO user_warehouse_access (user_id, warehouse_id, created_by_id)
     VALUES ($1, $2, $1), ($1, $3, $1)`,
    [
      registeredUser.id,
      warehouseRows.rows.find((row) => row.name === `dashboard-warehouse-allowed-lik-${testSuffix}`).id,
      warehouseRows.rows.find((row) => row.name === `dashboard-warehouse-inactive-lik-${testSuffix}`).id,
    ],
  );
  await pool.query(
    `INSERT INTO warehouse_transactions
       (warehouse_id, transaction_type, product_type, quantity_tonnes, sum,
        balance_after_tonnes, average_cost_after_per_tonne, transaction_date, source_type)
     VALUES
       ($1, 'receipt', 'kerosene', 1, 100, 1, 100, '2026-01-15', 'dashboard_history_test'),
       ($1, 'receipt', 'kerosene', 2, 300, 3, 150, '2026-03-15', 'dashboard_history_test')`,
    [warehouseRows.rows[0].id],
  );
  await pool.query(
    `UPDATE warehouses
        SET limit_volume_tonnes = 20,
            limit_product_type = 'kerosene',
            limit_expires_at = '2099-12-31'
      WHERE id = $1`,
    [warehouseRows.rows[0].id],
  );
  await pool.query(
    `INSERT INTO free_volume_allocations (warehouse_id, date, volume_tonnes)
     VALUES ($1, '2026-03-15', 7)`,
    [warehouseRows.rows[0].id],
  );
  await pool.query(
    `INSERT INTO plan_entries (warehouse_id, date, type, volume_tonnes, basis_id)
     VALUES ($1, '2026-01-15', 'income', 5, $2),
            ($1, '2026-01-16', 'expense', 3, $2),
            ($1, '2026-01-17', 'income', 2, $3),
            ($1, '2026-01-18', 'expense', 1, $3)`,
    [warehouseRows.rows[0].id, bases.rows[0].id, bases.rows[1].id],
  );
  await pool.query(
    `INSERT INTO warehouse_transactions
       (warehouse_id, transaction_type, product_type, quantity_tonnes, sum,
        balance_after_tonnes, average_cost_after_per_tonne, transaction_date, source_type)
     VALUES
       ($1, 'inventory', 'kerosene', 4, 0, 4, 100, '2026-01-20', 'dashboard_plan_fact_test'),
       ($1, 'inventory', 'kerosene', -2, 0, 2, 100, '2026-01-21', 'dashboard_plan_fact_test'),
       ($1, 'receipt', 'pvkj', 6, 0, 6, 100, '2026-01-22', 'dashboard_plan_fact_test'),
       ($1, 'issue', 'pvkj', -3, 0, 3, 100, '2026-01-23', 'dashboard_plan_fact_test'),
       ($1, 'receipt', NULL, 8, 0, 8, 100, '2026-01-24', 'dashboard_plan_fact_test'),
       ($1, 'issue', NULL, -4, 0, 4, 100, '2026-01-25', 'dashboard_plan_fact_test')`,
    [warehouseRows.rows[0].id],
  );
  await pool.query(
    `INSERT INTO plan_entries (warehouse_id, date, type, volume_tonnes, basis_id)
     VALUES ($1, '2026-02-10', 'income', 9, $2),
            ($1, '2026-02-11', 'expense', 6, $2)`,
    [warehouseRows.rows[0].id, bases.rows[0].id],
  );
  const allowedLikWarehouse = warehouseRows.rows.find(
    (row) => row.name === `dashboard-warehouse-allowed-lik-${testSuffix}`,
  );
  const restrictedLikWarehouse = warehouseRows.rows.find(
    (row) => row.name === `dashboard-warehouse-restricted-lik-${testSuffix}`,
  );
  await pool.query(
    `INSERT INTO warehouse_transactions
       (warehouse_id, transaction_type, product_type, quantity_tonnes, sum,
        balance_after_tonnes, transaction_date, source_type)
     VALUES
       ($1, 'receipt', 'kerosene', 1, 101, 1, '2099-01-02', 'dashboard_access_test'),
       ($2, 'receipt', 'kerosene', 2, 202, 2, '2099-01-03', 'dashboard_access_test')`,
    [allowedLikWarehouse.id, restrictedLikWarehouse.id],
  );
  await pool.query(
    `INSERT INTO transportation (buyer_id, deal_date, quantity_tonnes, is_draft, deleted_at)
     VALUES ($1, '2026-01-01', 1.25, false, NULL),
            ($1, '2026-01-15', 1.25, false, NULL),
            ($1, '2026-01-18', 8.5, false, NULL),
            ($1, '2026-01-25', 100, true, NULL),
            ($1, '2026-01-31', 2.5, false, NULL),
            ($1, '2026-01-10', 50, false, now()),
            ($1, '2025-12-01', 1.5, false, NULL),
            ($1, '2025-12-18', 4, false, NULL),
            ($1, '2025-12-31', 2.5, false, NULL),
            ($1, '2025-12-10', 50, false, now()),
            ($1, '2025-11-30', 40, false, NULL)`,
    [buyer.rows[0].id],
  );
  const available = await api("/api/dashboard/widgets/available");
  assert.equal(available.response.status, 200);
  assert.ok(available.body.every((widget) => widget.isCustom));
  assert.equal(available.body.some((widget) => widget.widgetKey === "opt_summary"), false);
  assert.equal(available.body.some((widget) => widget.widgetKey === "test_w_0"), false);

  const initial = await api("/api/dashboard/configuration");
  assert.equal(initial.response.status, 200);
  assert.equal(initial.body.isDefault, true);
  assert.ok(initial.body.widgets.length > 0);
  assert.ok(
    initial.body.widgets.every((item) => item.widgetKey.startsWith("custom-")),
    "new role defaults should use configurable custom widgets instead of legacy built-ins",
  );
  const initialTemplateKeys = new Set(
    (await api("/api/dashboard/widgets/custom")).body.map((item) => item.defaultConfig?.templateSourceKey).filter(Boolean),
  );
  assert.ok(initialTemplateKeys.size >= initial.body.widgets.length, "role defaults should be provisioned as editable personal widgets");
  const untouchedDefault = await pool.query(
    "SELECT count(*)::int AS count FROM dashboard_configurations WHERE user_id = $1",
    [registeredUser.id],
  );
  assert.equal(untouchedDefault.rows[0].count, 0, "viewing the role default must not create a personal configuration");
  const registeredRole = await pool.query("SELECT role_id FROM users WHERE id = $1", [registeredUser.id]);
  await pool.query(
    `INSERT INTO dashboard_templates
       (name, description, category, role_id, config_version, layout, widgets, is_system, is_active)
     VALUES ('Test role default', 'Test fixture', 'role', $1, 2, $2::jsonb, $3::jsonb, true, true)`,
    [registeredRole.rows[0].role_id, JSON.stringify(initial.body.layout), JSON.stringify(initial.body.widgets)],
  );
  const roleTemplateDefault = await api("/api/dashboard/configuration");
  assert.equal(roleTemplateDefault.response.status, 200);
  assert.equal(roleTemplateDefault.body.isDefault, true);
  assert.equal(roleTemplateDefault.body.widgets.length, initial.body.widgets.length);

  const widget = {
    id: "opt-main",
    widgetKey: "opt_summary",
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    config: { range: "month" },
  };
  const layout = [{ i: widget.id, x: 0, y: 0, w: 6, h: 3 }];
  const saved = await api("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({ layout, widgets: [widget] }),
  });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.body.widgets[0].config.range, "month");
  assert.equal(saved.body.configVersion, 2);

  const readBack = await api("/api/dashboard/configuration");
  assert.equal(readBack.response.status, 200);
  assert.equal(readBack.body.widgets[0].widgetKey, "opt_summary");
  assert.equal(readBack.body.configVersion, 2);

  const customSummary = await api("/api/dashboard/widget/opt_summary?range=custom&from=2026-01-01&to=2026-01-31");
  assert.equal(customSummary.response.status, 200);
  assert.equal(customSummary.body.operationCount, 2);
  assert.equal(customSummary.body.totalRevenue, 400);
  assert.equal(customSummary.body.totalProfit, 100);
  assert.equal(customSummary.body.totalVolumeTonnes, 4);
  assert.equal(customSummary.body.averageMargin, 25);
  assert.deepEqual(customSummary.body.previousPeriod, {
    startDate: "2025-12-01",
    endDate: "2025-12-31",
    operationCount: 2,
    totalRevenue: 50,
    totalProfit: 5,
    totalVolumeTonnes: 0.5,
  });
  assert.deepEqual(customSummary.body.changes.totalRevenue, { absolute: 350, percentage: 700 });
  assert.deepEqual(customSummary.body.changes.totalProfit, { absolute: 95, percentage: 1900 });
  assert.deepEqual(customSummary.body.changes.totalVolumeTonnes, { absolute: 3.5, percentage: 700 });
  const explicitSummaryComparison = await api(
    "/api/dashboard/widget/opt_summary?range=custom&from=2026-01-01&to=2026-01-31&compareFrom=2025-11-01&compareTo=2025-11-30",
  );
  assert.equal(explicitSummaryComparison.response.status, 200);
  assert.equal(explicitSummaryComparison.body.previousPeriod.startDate, "2025-11-01");
  assert.equal(explicitSummaryComparison.body.previousPeriod.endDate, "2025-11-30");
  assert.equal(explicitSummaryComparison.body.previousPeriod.operationCount, 0);
  const filteredSummary = await api(`/api/dashboard/widget/opt_summary?range=custom&from=2026-01-01&to=2026-01-31&basisId=${bases.rows[0].id}`);
  assert.equal(filteredSummary.response.status, 200);
  assert.equal(filteredSummary.body.operationCount, 1);
  assert.equal(filteredSummary.body.totalRevenue, 100);
  assert.equal(filteredSummary.body.previousPeriod.totalRevenue, 50);
  assert.equal(filteredSummary.body.changes.totalRevenue.percentage, 100);
  const zeroBaseline = await api(`/api/dashboard/widget/opt_summary?range=custom&from=2026-01-01&to=2026-01-31&basisId=${bases.rows[1].id}`);
  assert.equal(zeroBaseline.response.status, 200);
  assert.equal(zeroBaseline.body.totalRevenue, 300);
  assert.equal(zeroBaseline.body.previousPeriod.operationCount, 1);
  assert.equal(zeroBaseline.body.previousPeriod.totalRevenue, 0);
  assert.equal(zeroBaseline.body.changes.totalRevenue.percentage, null);
  const refuelingSummary = await api("/api/dashboard/widget/refueling_summary?range=custom&from=2026-01-01&to=2026-01-31");
  assert.equal(refuelingSummary.response.status, 200);
  assert.equal(refuelingSummary.body.totalRevenue, 200);
  assert.equal(refuelingSummary.body.totalProfit, 20);
  assert.equal(refuelingSummary.body.totalVolumeTonnes, 2);
  assert.equal(refuelingSummary.body.previousPeriod.totalRevenue, 100);
  assert.equal(refuelingSummary.body.changes.totalRevenue.percentage, 100);
  const periodOptStats = await api("/api/dashboard/widget/opt_stats?range=custom&from=2026-01-01&to=2026-01-31");
  assert.equal(periodOptStats.response.status, 200);
  assert.equal(periodOptStats.body.value, 2);
  assert.equal(periodOptStats.body.startDate, "2026-01-01");
  const periodRefuelingStats = await api("/api/dashboard/widget/refueling_stats?range=custom&from=2026-01-01&to=2026-01-31");
  assert.equal(periodRefuelingStats.response.status, 200);
  assert.equal(periodRefuelingStats.body.value, 1);
  const periodProfit = await api("/api/dashboard/widget/profit_month?range=custom&from=2026-01-01&to=2026-01-31");
  assert.equal(periodProfit.response.status, 200);
  assert.equal(periodProfit.body.value, 120);
  const invalidPeriodStats = await api("/api/dashboard/widget/opt_stats?range=custom&from=2026-01-01");
  assert.equal(invalidPeriodStats.response.status, 400);
  const emptyBaseline = await api("/api/dashboard/widget/opt_summary?range=custom&from=2026-03-01&to=2026-03-31");
  assert.equal(emptyBaseline.response.status, 200);
  assert.equal(emptyBaseline.body.operationCount, 0);
  assert.equal(emptyBaseline.body.previousPeriod.operationCount, 0);
  assert.equal(emptyBaseline.body.changes.totalRevenue.percentage, null);
  assert.equal(emptyBaseline.body.changes.totalProfit.percentage, null);
  assert.equal(emptyBaseline.body.changes.totalVolumeTonnes.percentage, null);
  const filterOptions = await api("/api/dashboard/widget/opt_summary/filters");
  assert.equal(filterOptions.response.status, 200);
  assert.deepEqual(filterOptions.body.map((item) => item.id).sort(), bases.rows.map((item) => item.id).sort());
  const invalidSummaryQuery = await api("/api/dashboard/widget/opt_summary?range=custom&from=2026-01-01");
  assert.equal(invalidSummaryQuery.response.status, 400);

  const invalidLayout = await api("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({ layout: [], widgets: [widget] }),
  });
  assert.equal(invalidLayout.response.status, 400);

  const unauthorizedWidget = await api("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({
      layout: [{ i: "private", x: 0, y: 0, w: 4, h: 2 }],
      widgets: [{ id: "private", widgetKey: "unregistered_private_widget", x: 0, y: 0, w: 4, h: 2 }],
    }),
  });
  assert.equal(unauthorizedWidget.response.status, 403);

  const template = await api("/api/dashboard/templates", {
    method: "POST",
    body: JSON.stringify({ name: "Личный шаблон", layout, widgets: [widget] }),
  });
  assert.equal(template.response.status, 200);
  assert.equal(template.body.configVersion, 2);
  const templates = await api("/api/dashboard/templates");
  assert.equal(templates.response.status, 200);
  assert.equal(templates.body.find((item) => item.id === template.body.id)?.canDelete, true);
  const legacySystemTemplateInsert = await pool.query(
    `INSERT INTO dashboard_templates
       (name, description, category, config_version, layout, widgets, is_system, is_active)
     VALUES
       ('Основной дашборд', 'Legacy system preset fixture', 'system', 2, '[]'::jsonb, '[]'::jsonb, true, true)
     RETURNING id`,
  );
  const templateListWithLegacy = await api("/api/dashboard/templates");
  assert.equal(templateListWithLegacy.response.status, 200);
  assert.equal(
    templateListWithLegacy.body.some((item) => item.id === legacySystemTemplateInsert.rows[0].id),
    false,
    "legacy system presets should not be offered in the new template flow",
  );
  const retiredLegacyTemplate = await api(`/api/dashboard/templates/${legacySystemTemplateInsert.rows[0].id}`);
  assert.equal(retiredLegacyTemplate.response.status, 404);
  const applyRetiredLegacyTemplate = await api(
    `/api/dashboard/templates/${legacySystemTemplateInsert.rows[0].id}/apply`,
    { method: "POST" },
  );
  assert.equal(applyRetiredLegacyTemplate.response.status, 404);

  const applied = await api(`/api/dashboard/templates/${template.body.id}/apply`, { method: "POST" });
  assert.equal(applied.response.status, 200);
  assert.equal(applied.body.widgets[0].widgetKey, "opt_summary");

  const removed = await api(`/api/dashboard/templates/${template.body.id}`, { method: "DELETE" });
  assert.equal(removed.response.status, 200);

  const exported = await api("/api/dashboard/export");
  assert.equal(exported.response.status, 200);
  assert.equal(exported.body.version, "1.2");
  const imported = await api("/api/dashboard/import", {
    method: "POST",
    body: JSON.stringify(exported.body),
  });
  assert.equal(imported.response.status, 200);

  const reset = await api("/api/dashboard/reset", { method: "POST" });
  assert.equal(reset.response.status, 200);
  assert.ok(reset.body.widgets.length > 0);
  assert.ok(reset.body.widgets.every((item) => item.widgetKey.startsWith("custom-")));

  const customConfig = {
    range: "custom",
    from: "2026-01-01",
    to: "2026-01-31",
    groupBy: "day",
  };
  const customCatalog = await api("/api/dashboard/widgets/custom/catalog");
  assert.equal(customCatalog.response.status, 200);
  assert.ok(customCatalog.body.some((item) => item.key === "opt.operation_count"));
  assert.ok(customCatalog.body.some((item) => item.key === "refueling.profit"));
  assert.ok(customCatalog.body.some((item) => item.key === "warehouse.stock_tonnes" && item.unit === "т" && item.periodType === "snapshot"));
  assert.ok(customCatalog.body.some((item) => item.key === "logistics.delivery_count" && item.unit === "шт."));
  assert.ok(customCatalog.body.some((item) => item.key === "logistics.delivery_volume_tonnes" && item.unit === "т"));
  for (const metricKey of [
    "planning.expense_plan_tonnes",
    "planning.expense_actual_tonnes",
    "planning.plan_fact_by_basis",
    "planning.plan_fact_by_warehouse",
    "exchange.advance_balance",
    "logistics.fleet_status",
    "logistics.fleet_load_by_carrier",
    "logistics.plan_route_count",
    "logistics.unplanned_route_count",
    "logistics.weekly_plan_summary",
    "opt.margin_percent",
    "refueling.margin_percent",
    "abroad.margin_percent",
    "logistics.margin_percent",
    "dashboard.directional_profitability",
  ]) {
    assert.ok(customCatalog.body.some((item) => item.key === metricKey), `custom metric catalog should include ${metricKey}`);
  }

  for (const metricKey of [
    "planning.expense_plan_tonnes",
    "planning.expense_actual_tonnes",
    "planning.plan_fact_by_basis",
    "planning.plan_fact_by_warehouse",
    "exchange.advance_balance",
    "logistics.fleet_status",
    "logistics.fleet_load_by_carrier",
    "logistics.plan_route_count",
    "logistics.unplanned_route_count",
    "logistics.weekly_plan_summary",
    "opt.margin_percent",
    "refueling.margin_percent",
    "abroad.margin_percent",
    "logistics.margin_percent",
    "dashboard.directional_profitability",
  ]) {
    const preview = await api("/api/dashboard/widgets/custom/preview", {
      method: "POST",
      body: JSON.stringify({
        metricKey,
        visualization: "bar",
        config: { range: "custom", from: "2026-01-01", to: "2026-01-31" },
      }),
    });
    assert.equal(preview.response.status, 200, `${metricKey} should have a working safe preview`);
    assert.ok(Array.isArray(preview.body.series));
  }

  const availableDashboardWarehouses = await api("/api/dashboard/widgets/custom/warehouses");
  assert.equal(availableDashboardWarehouses.response.status, 200);
  assert.ok(availableDashboardWarehouses.body.some((warehouse) => warehouse.id === warehouseRows.rows[0].id));
  assert.ok(availableDashboardWarehouses.body.some((warehouse) => warehouse.id === warehouseRows.rows[2].id));
  assert.equal(
    availableDashboardWarehouses.body.some((warehouse) => warehouse.id === warehouseRows.rows[3].id),
    false,
    "warehouse picker must not disclose restricted LIK warehouses",
  );
  assert.equal(
    availableDashboardWarehouses.body.some((warehouse) => warehouse.id === warehouseRows.rows[1].id),
    false,
    "warehouse picker must omit inactive warehouses",
  );
  assert.equal(
    availableDashboardWarehouses.body.some((warehouse) => warehouse.id === warehouseRows.rows[4].id),
    false,
    "warehouse picker must omit inactive LIK warehouses even when they are assigned",
  );
  const availableDashboardBases = await api("/api/dashboard/widgets/custom/bases");
  assert.equal(availableDashboardBases.response.status, 200);
  assert.ok(availableDashboardBases.body.some((basis) => basis.id === bases.rows[0].id));
  assert.ok(availableDashboardBases.body.some((basis) => basis.id === bases.rows[1].id));
  assert.equal(availableDashboardBases.body.some((basis) => basis.id === hiddenAirport.rows[0].id), false,
    "airport options must omit bases reachable only through an inaccessible warehouse");
  const counterpartyMarginOptions = await api("/api/dashboard/widgets/custom/counterparty-margin-options");
  assert.equal(counterpartyMarginOptions.response.status, 200);
  assert.ok(counterpartyMarginOptions.body.some((option) => option.key === `customer:${buyer.rows[0].id}`));
  assert.ok(counterpartyMarginOptions.body.some((option) => option.key === `supplier:${supplier.rows[0].id}`));
  const basisPlanFactPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_basis",
      visualization: "table",
      config: { ...customConfig, basisIds: [bases.rows[0].id, bases.rows[1].id] },
    }),
  });
  assert.equal(basisPlanFactPreview.response.status, 200);
  assert.equal(basisPlanFactPreview.body.startDate, "2026-01-01");
  assert.equal(basisPlanFactPreview.body.endDate, "2026-01-31");
  const basisAPlanFact = (product) => basisPlanFactPreview.body.series.find(
    (row) => row.label === `${bases.rows[0].name} · ${product}`,
  );
  const basisBPlanFact = (product) => basisPlanFactPreview.body.series.find(
    (row) => row.label === `${bases.rows[1].name} · ${product}`,
  );
  const basisAKerosene = basisAPlanFact("Керосин");
  assert.deepEqual(
    [basisAKerosene.plannedIncomeTonnes, basisAKerosene.actualIncomeTonnes,
      basisAKerosene.plannedExpenseTonnes, basisAKerosene.actualExpenseTonnes,
      basisAKerosene.incomeCompletionPercent],
    [5, 5, 3, 2, 100],
  );
  assert.ok(Math.abs(basisAKerosene.expenseCompletionPercent - 200 / 3) < 1e-9);
  const basisAPvkj = basisAPlanFact("ПВКЖ");
  assert.deepEqual(
    [basisAPvkj.plannedIncomeTonnes, basisAPvkj.plannedExpenseTonnes,
      basisAPvkj.actualIncomeTonnes, basisAPvkj.actualExpenseTonnes],
    [0, 0, 6, 3],
    "PVKJ actuals must stay out of the kerosene plan/fact row",
  );
  const basisAUnclassified = basisAPlanFact("Без продукта");
  assert.deepEqual(
    [basisAUnclassified.plannedIncomeTonnes, basisAUnclassified.plannedExpenseTonnes,
      basisAUnclassified.actualIncomeTonnes, basisAUnclassified.actualExpenseTonnes],
    [0, 0, 8, 4],
    "actuals without product_type must have a separate plan/fact row",
  );
  assert.equal(basisBPlanFact("Керосин").actualIncomeTonnes, basisAKerosene.actualIncomeTonnes,
    "a shared warehouse's fact is visible under each linked airport, without adding a duplicated airport grand total");
  assert.equal(basisBPlanFact("ПВКЖ").actualIncomeTonnes, basisAPvkj.actualIncomeTonnes);
  assert.equal(basisBPlanFact("Без продукта").actualIncomeTonnes, basisAUnclassified.actualIncomeTonnes);

  const basisEmptyMonthComparison = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_basis",
      visualization: "bar",
      config: {
        ...customConfig,
        basisIds: [bases.rows[0].id],
        compareFrom: "2025-12-01",
        compareTo: "2025-12-31",
      },
    }),
  });
  assert.equal(basisEmptyMonthComparison.response.status, 200);
  assert.ok(basisEmptyMonthComparison.body.comparisonSeries.length > 0,
    "an empty comparison month should still return zero-valued series");
  assert.ok(basisEmptyMonthComparison.body.comparisonSeries.every((row) => (
    row.plannedIncomeTonnes === 0
    && row.actualIncomeTonnes === 0
    && row.plannedExpenseTonnes === 0
    && row.actualExpenseTonnes === 0
  )), "empty comparison month should show zero for every plan/fact measure");
  const basisPreviousMonthComparison = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_basis",
      visualization: "bar",
      config: {
        ...customConfig,
        from: "2026-02-01",
        to: "2026-02-28",
        basisIds: [bases.rows[0].id],
        compareFrom: "2026-01-01",
        compareTo: "2026-01-31",
      },
    }),
  });
  assert.equal(basisPreviousMonthComparison.response.status, 200);
  const basisFebruaryKerosene = basisPreviousMonthComparison.body.series.find(
    (row) => row.label === `${bases.rows[0].name} · Керосин`,
  );
  const basisJanuaryKerosene = basisPreviousMonthComparison.body.comparisonSeries.find(
    (row) => row.label === `${bases.rows[0].name} · Керосин`,
  );
  assert.deepEqual(
    [basisFebruaryKerosene.plannedIncomeTonnes, basisFebruaryKerosene.actualIncomeTonnes,
      basisFebruaryKerosene.plannedExpenseTonnes, basisFebruaryKerosene.actualExpenseTonnes],
    [9, 0, 6, 0],
  );
  assert.deepEqual(
    [basisJanuaryKerosene.plannedIncomeTonnes, basisJanuaryKerosene.actualIncomeTonnes,
      basisJanuaryKerosene.plannedExpenseTonnes, basisJanuaryKerosene.actualExpenseTonnes],
    [5, 5, 3, 2],
    "the comparison series should contain the previous month's plan/fact values",
  );

  const basisExpenseExecutionPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.expense_execution_by_basis",
      visualization: "table",
      config: { ...customConfig, basisIds: [bases.rows[0].id] },
    }),
  });
  assert.equal(basisExpenseExecutionPreview.response.status, 200);
  const basisExpenseKerosene = basisExpenseExecutionPreview.body.series.find(
    (row) => row.label === `${bases.rows[0].name} · Керосин`,
  );
  const basisExpensePvkj = basisExpenseExecutionPreview.body.series.find(
    (row) => row.label === `${bases.rows[0].name} · ПВКЖ`,
  );
  const basisExpenseUnclassified = basisExpenseExecutionPreview.body.series.find(
    (row) => row.label === `${bases.rows[0].name} · Без продукта`,
  );
  assert.deepEqual(
    [basisExpenseKerosene.plannedExpenseTonnes, basisExpenseKerosene.actualExpenseTonnes],
    [3, 2],
  );
  assert.deepEqual(
    [basisExpensePvkj.plannedExpenseTonnes, basisExpensePvkj.actualExpenseTonnes],
    [0, 3],
    "PVKJ actual expenses must remain separate in airport expense execution",
  );
  assert.deepEqual(
    [basisExpenseUnclassified.plannedExpenseTonnes, basisExpenseUnclassified.actualExpenseTonnes],
    [0, 4],
    "unclassified actual expenses must remain separate in airport expense execution",
  );
  const warehousePlanFactPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_warehouse",
      visualization: "table",
      config: { ...customConfig, warehouseIds: [warehouseRows.rows[0].id] },
    }),
  });
  assert.equal(warehousePlanFactPreview.response.status, 200);
  assert.equal(warehousePlanFactPreview.body.startDate, "2026-01-01");
  assert.equal(warehousePlanFactPreview.body.endDate, "2026-01-31");
  const warehousePlanFact = (product) => warehousePlanFactPreview.body.series.find(
    (row) => row.label === `${warehouseRows.rows[0].name} · ${product}`,
  );
  const warehouseKerosene = warehousePlanFact("Керосин");
  assert.deepEqual(
    [warehouseKerosene.allocatedVolumeTonnes, warehouseKerosene.limitVolumeTonnes, warehouseKerosene.limitActive],
    [0, 20, true],
    "warehouse plan/fact should include the selected-period allocation and active storage limit",
  );
  assert.deepEqual(
    [warehouseKerosene.plannedIncomeTonnes, warehouseKerosene.actualIncomeTonnes,
      warehouseKerosene.plannedExpenseTonnes, warehouseKerosene.actualExpenseTonnes],
    [7, 5, 4, 2],
    "warehouse plan totals must include the kerosene plan and exclude other products' facts",
  );
  assert.deepEqual(
    [warehousePlanFact("ПВКЖ").plannedIncomeTonnes, warehousePlanFact("ПВКЖ").plannedExpenseTonnes,
      warehousePlanFact("ПВКЖ").actualIncomeTonnes, warehousePlanFact("ПВКЖ").actualExpenseTonnes],
    [0, 0, 6, 3],
  );
  assert.deepEqual(
    [warehousePlanFact("Без продукта").plannedIncomeTonnes, warehousePlanFact("Без продукта").plannedExpenseTonnes,
      warehousePlanFact("Без продукта").actualIncomeTonnes, warehousePlanFact("Без продукта").actualExpenseTonnes],
    [0, 0, 8, 4],
  );
  const warehousePreviousMonthComparison = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_warehouse",
      visualization: "bar",
      config: {
        ...customConfig,
        from: "2026-02-01",
        to: "2026-02-28",
        warehouseIds: [warehouseRows.rows[0].id],
        compareFrom: "2026-01-01",
        compareTo: "2026-01-31",
      },
    }),
  });
  assert.equal(warehousePreviousMonthComparison.response.status, 200);
  const warehouseFebruaryKerosene = warehousePreviousMonthComparison.body.series.find(
    (row) => row.label === `${warehouseRows.rows[0].name} · Керосин`,
  );
  const warehouseJanuaryKerosene = warehousePreviousMonthComparison.body.comparisonSeries.find(
    (row) => row.label === `${warehouseRows.rows[0].name} · Керосин`,
  );
  assert.deepEqual(
    [warehouseFebruaryKerosene.plannedIncomeTonnes, warehouseFebruaryKerosene.actualIncomeTonnes,
      warehouseFebruaryKerosene.plannedExpenseTonnes, warehouseFebruaryKerosene.actualExpenseTonnes],
    [9, 0, 6, 0],
  );
  assert.deepEqual(
    [warehouseJanuaryKerosene.plannedIncomeTonnes, warehouseJanuaryKerosene.actualIncomeTonnes,
      warehouseJanuaryKerosene.plannedExpenseTonnes, warehouseJanuaryKerosene.actualExpenseTonnes],
    [7, 5, 4, 2],
    "warehouse comparison should retain the previous month's distinct values",
  );
  const restrictedWarehousePlanFactPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_warehouse",
      visualization: "table",
      config: { ...customConfig, warehouseIds: [warehouseRows.rows[3].id] },
    }),
  });
  assert.equal(restrictedWarehousePlanFactPreview.response.status, 200);
  assert.deepEqual(restrictedWarehousePlanFactPreview.body.series, [],
    "plan/fact must not disclose data for a warehouse outside the user's access list");
  const tooManyPlanFactWarehouses = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_warehouse",
      visualization: "table",
      config: { ...customConfig, warehouseIds: Array.from({ length: 11 }, () => randomUUID()) },
    }),
  });
  assert.equal(tooManyPlanFactWarehouses.response.status, 400, "plan/fact selection must enforce the ten-warehouse limit in the API");
  const tooManyPlanFactBases = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_basis",
      visualization: "table",
      config: { ...customConfig, basisIds: Array.from({ length: 11 }, () => randomUUID()) },
    }),
  });
  assert.equal(tooManyPlanFactBases.response.status, 400, "airport selection must enforce the ten-basis limit in the API");

  const warehousePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "warehouse.stock_tonnes",
      visualization: "kpi",
      config: { range: "custom", from: "2020-01-01", to: "2020-01-02" },
    }),
  });
  assert.equal(warehousePreview.response.status, 200);
  assert.equal(warehousePreview.body.value, 20.75, "warehouse snapshot should sum active accessible warehouse balances");
  assert.equal(warehousePreview.body.startDate, warehousePreview.body.endDate, "warehouse balances are reported as a current snapshot");
  for (const [metricKey, expected] of [
    ["warehouse.stock_kerosene_tonnes", 15.5],
    ["warehouse.stock_pvkj_tonnes", 5.25],
  ]) {
    assert.ok(customCatalog.body.some((item) => item.key === metricKey && item.unit === "т" && item.periodType === "snapshot"));
    const fuelStockPreview = await api("/api/dashboard/widgets/custom/preview", {
      method: "POST",
      body: JSON.stringify({ metricKey, visualization: "kpi", config: {} }),
    });
    assert.equal(fuelStockPreview.response.status, 200);
    assert.equal(fuelStockPreview.body.value, expected, `${metricKey} should include only active accessible warehouses`);
    assert.equal(fuelStockPreview.body.unit, "т");
    assert.equal(fuelStockPreview.body.startDate, fuelStockPreview.body.endDate);
  }
  const selectedWarehousePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "warehouse.stock_kerosene_tonnes",
      visualization: "kpi",
      config: { warehouseIds: [warehouseRows.rows[2].id, warehouseRows.rows[3].id] },
    }),
  });
  assert.equal(selectedWarehousePreview.response.status, 200);
  assert.equal(selectedWarehousePreview.body.value, 3, "preview must restrict results to selected warehouses the user can access");
  const monthlyStockComparison = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "warehouse.monthly_stock_economics",
      visualization: "bar",
      config: {
        range: "custom",
        from: "2026-03-01",
        to: "2026-03-31",
        compareFrom: "2026-02-01",
        compareTo: "2026-02-28",
        warehouseIds: [warehouseRows.rows[0].id],
        productTypes: ["kerosene"],
        stockSeriesMode: "warehouse_product",
      },
    }),
  });
  assert.equal(monthlyStockComparison.response.status, 200);
  assert.equal(monthlyStockComparison.body.value, 3);
  assert.equal(monthlyStockComparison.body.previousPeriod.value, 2);
  assert.equal(monthlyStockComparison.body.series.length, 1, "warehouse economics should return the selected period snapshot");
  assert.equal(monthlyStockComparison.body.series[0].label, "2026-03");
  const warehouseEconomics = monthlyStockComparison.body.warehouseEconomySeries.find(
    (item) => item.month === "2026-03" && item.warehouseId === warehouseRows.rows[0].id,
  );
  assert.ok(warehouseEconomics, "monthly stock mode should include per-warehouse economics");
  assert.equal(warehouseEconomics.allocatedVolumeTonnes, 7);
  assert.equal(warehouseEconomics.limitVolumeTonnes, 20);
  assert.equal(warehouseEconomics.limitActive, true);
  assert.equal(warehouseEconomics.limitProductType, "kerosene");
  assert.deepEqual(
    warehouseEconomics.products.find((product) => product.productType === "kerosene"),
    {
      productType: "kerosene",
      stockTonnes: 3,
      averageCostPerTonne: 150,
      stockValue: 450,
      plannedIncomeTonnes: 0,
      plannedExpenseTonnes: 0,
      actualIncomeTonnes: 2,
      actualExpenseTonnes: 0,
      incomeCompletionPercent: null,
      expenseCompletionPercent: null,
    },
  );
  const warehouseEconomicsWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Экономика остатков без режима в сохранённой настройке",
      metricKey: "warehouse.monthly_stock_economics",
      visualization: "bar",
      defaultConfig: {
        warehouseIds: [warehouseRows.rows[0].id],
        productTypes: ["kerosene"],
      },
    }),
  });
  assert.equal(warehouseEconomicsWidget.response.status, 201);
  const warehouseEconomicsWidgetData = await api(
    `/api/dashboard/widget/${warehouseEconomicsWidget.body.widgetKey}?range=custom&from=2026-03-01&to=2026-03-31&warehouseIds=${warehouseRows.rows[0].id}&productTypes=kerosene&stockSeriesMode=warehouse_product`,
  );
  assert.equal(warehouseEconomicsWidgetData.response.status, 200);
  assert.ok(
    warehouseEconomicsWidgetData.body.warehouseEconomySeries?.some((item) => item.warehouseId === warehouseRows.rows[0].id),
    "the dashboard query mode must return detailed warehouse economy rows even when the saved config has no mode",
  );
  const selectedWarehouseWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Керосин на выбранном складе",
      metricKey: "warehouse.stock_kerosene_tonnes",
      visualization: "kpi",
      defaultConfig: { warehouseIds: [warehouseRows.rows[2].id, warehouseRows.rows[3].id] },
    }),
  });
  assert.equal(selectedWarehouseWidget.response.status, 201);
  assert.deepEqual(selectedWarehouseWidget.body.defaultConfig.warehouseIds, [
    warehouseRows.rows[2].id,
    warehouseRows.rows[3].id,
  ]);
  const selectedWarehouseWidgetData = await api(`/api/dashboard/widget/${selectedWarehouseWidget.body.widgetKey}`);
  assert.equal(selectedWarehouseWidgetData.response.status, 200);
  assert.equal(selectedWarehouseWidgetData.body.value, selectedWarehousePreview.body.value);
  await pool.query(
    "DELETE FROM user_warehouse_access WHERE user_id = $1 AND warehouse_id = $2",
    [registeredUser.id, warehouseRows.rows[2].id],
  );
  const updatedAccessWidgetData = await api(`/api/dashboard/widget/${selectedWarehouseWidget.body.widgetKey}`);
  assert.equal(updatedAccessWidgetData.response.status, 200);
  assert.equal(updatedAccessWidgetData.body.value, 0, "saved widget data must recheck current warehouse access");
  await pool.query(
    `INSERT INTO user_warehouse_access (user_id, warehouse_id, created_by_id)
     VALUES ($1, $2, $1)`,
    [registeredUser.id, warehouseRows.rows[2].id],
  );

  const deniedSelectedWarehousePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "warehouse.stock_kerosene_tonnes",
      visualization: "kpi",
      config: { warehouseIds: [warehouseRows.rows[3].id] },
    }),
  });
  assert.equal(deniedSelectedWarehousePreview.response.status, 200);
  assert.equal(deniedSelectedWarehousePreview.body.value, 0, "restricted warehouse balances must be excluded even when explicitly requested");

  const logisticsCountPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.delivery_count",
      visualization: "line",
      config: customConfig,
    }),
  });
  assert.equal(logisticsCountPreview.response.status, 200);
  assert.equal(logisticsCountPreview.body.value, 4, "current-period boundaries should be inclusive and drafts or deleted records should be excluded");
  assert.deepEqual(logisticsCountPreview.body.previousPeriod, {
    startDate: "2025-12-01",
    endDate: "2025-12-31",
    value: 3,
    operationCount: 3,
  }, "the previous period should have the same length and include both boundary dates");
  assert.deepEqual(logisticsCountPreview.body.changes.value, { absolute: 1, percentage: 33.33 });

  const logisticsVolumePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.delivery_volume_tonnes",
      visualization: "bar",
      config: customConfig,
    }),
  });
  assert.equal(logisticsVolumePreview.response.status, 200);
  assert.equal(logisticsVolumePreview.body.value, 13.5, "transportation volume should use its own module and selected period");
  assert.deepEqual(logisticsVolumePreview.body.changes.value, { absolute: 5.5, percentage: 68.75 });
  const createdLogisticsWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Перевозки за период",
      metricKey: "logistics.delivery_count",
      visualization: "kpi",
      defaultConfig: customConfig,
    }),
  });
  assert.equal(createdLogisticsWidget.response.status, 201);
  assert.match(createdLogisticsWidget.body.widgetKey, /^custom-logistics-/);
  const logisticsWidgetData = await api(
    `/api/dashboard/widget/${createdLogisticsWidget.body.widgetKey}?range=custom&from=2026-01-01&to=2026-01-31`,
  );
  assert.equal(logisticsWidgetData.response.status, 200);
  assert.equal(logisticsWidgetData.body.value, 4);
  assert.equal(logisticsWidgetData.body.previousPeriod.value, 3);
  assert.deepEqual(logisticsWidgetData.body.changes.value, { absolute: 1, percentage: 33.33 });

  const warehouseOnlyRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-warehouse-only-${randomUUID()}`, ["warehouses.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [warehouseOnlyRole.rows[0].id, registeredUser.id]);
  const warehouseOnlyCatalog = await api("/api/dashboard/widgets/custom/catalog");
  assert.ok(warehouseOnlyCatalog.body.some((item) => item.key === "warehouse.stock_tonnes"));
  assert.ok(warehouseOnlyCatalog.body.some((item) => item.key === "warehouse.stock_kerosene_tonnes"));
  assert.ok(warehouseOnlyCatalog.body.some((item) => item.key === "warehouse.stock_pvkj_tonnes"));
  assert.equal(warehouseOnlyCatalog.body.some((item) => item.key.startsWith("logistics.")), false);
  assert.equal(warehouseOnlyCatalog.body.some((item) => item.key === "planning.plan_fact_by_basis"), false);
  assert.equal(warehouseOnlyCatalog.body.some((item) => item.key === "planning.plan_fact_by_warehouse"), false);
  const warehouseOnlyAvailable = await api("/api/dashboard/widgets/available");
  assert.equal(warehouseOnlyAvailable.body.some((item) => item.widgetKey === createdLogisticsWidget.body.widgetKey), false);
  const deniedLogisticsWidgetData = await api(`/api/dashboard/widget/${createdLogisticsWidget.body.widgetKey}`);
  assert.equal(deniedLogisticsWidgetData.response.status, 403);
  const deniedLogisticsPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "logistics.delivery_count", visualization: "kpi", config: customConfig }),
  });
  assert.equal(deniedLogisticsPreview.response.status, 403);
  const deniedPlanFactPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_basis",
      visualization: "table",
      config: { ...customConfig, basisIds: [bases.rows[0].id] },
    }),
  });
  assert.equal(deniedPlanFactPreview.response.status, 403);
  const deniedWarehousePlanFactPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "planning.plan_fact_by_warehouse",
      visualization: "table",
      config: { ...customConfig, warehouseIds: [warehouseRows.rows[0].id] },
    }),
  });
  assert.equal(deniedWarehousePlanFactPreview.response.status, 403);

  const transportationOnlyRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-transportation-only-${randomUUID()}`, ["transportation.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [transportationOnlyRole.rows[0].id, registeredUser.id]);
  const transportationOnlyCatalog = await api("/api/dashboard/widgets/custom/catalog");
  assert.equal(transportationOnlyCatalog.body.some((item) => item.key === "warehouse.stock_tonnes"), false);
  assert.equal(transportationOnlyCatalog.body.some((item) => item.key === "warehouse.stock_kerosene_tonnes"), false);
  assert.equal(transportationOnlyCatalog.body.some((item) => item.key === "warehouse.stock_pvkj_tonnes"), false);
  assert.ok(transportationOnlyCatalog.body.some((item) => item.key === "logistics.delivery_count"));
  const transportationOnlyAvailable = await api("/api/dashboard/widgets/available");
  assert.ok(transportationOnlyAvailable.body.some((item) => item.widgetKey === createdLogisticsWidget.body.widgetKey));
  const deniedWarehousePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "warehouse.stock_tonnes", visualization: "kpi", config: {} }),
  });
  assert.equal(deniedWarehousePreview.response.status, 403);
  const deniedFuelStockPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "warehouse.stock_pvkj_tonnes", visualization: "kpi", config: {} }),
  });
  assert.equal(deniedFuelStockPreview.response.status, 403);

  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [customMetricRole.rows[0].id, registeredUser.id]);
  const customPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "opt.operation_count",
      visualization: "line",
      config: customConfig,
    }),
  });
  assert.equal(customPreview.response.status, 200);
  assert.equal(customPreview.body.value, 2);
  assert.equal(customPreview.body.series.length, 2);

  const exchangeDeal = await pool.query(
    `INSERT INTO exchange_deals
       (deal_number, deal_date, seller_id, buyer_id, weight_ton, actual_weight_ton,
        price_per_ton, is_received_at_warehouse, is_draft)
     VALUES ($1, '2026-01-22', $2, $3, 4.25, 4.25, 500, true, false)
     RETURNING id`,
    [`dashboard-exchange-${testSuffix}`, supplier.rows[0].id, buyer.rows[0].id],
  );
  await pool.query(
    `INSERT INTO refueling_abroad
       (refueling_date, product_type, quantity_tonnes, sale_amount_rub, airport, country,
        aircraft_number, flight_number, is_draft)
     VALUES ('2026-01-16', 'kerosene', 1.5, 250, $1, 'Тестовая страна', 'AB-123', 'AB-456', false)`,
    [`dashboard-abroad-airport-${testSuffix}`],
  );
  const advanceCard = await pool.query(
    `INSERT INTO exchange_advance_cards (seller_id, current_balance, is_active)
     VALUES ($1, 300, true) RETURNING id`,
    [supplier.rows[0].id],
  );
  await pool.query(
    `INSERT INTO exchange_advance_transactions
       (card_id, transaction_type, amount, balance_after, description, transaction_date)
     VALUES ($1, 'income', 75, 300, 'Тестовый аванс', '2026-01-17')`,
    [advanceCard.rows[0].id],
  );
  await pool.query(
    `INSERT INTO movement
       (movement_date, movement_type, product_type, to_warehouse_id, supplier_id,
        quantity_tonnes, is_draft, from_exchange, exchange_id)
     VALUES
       ('2026-01-21', 'receipt', 'kerosene', $1, $2, 2.5, false, false, NULL),
       ('2026-01-22', 'receipt', 'kerosene', $1, $2, 4.25, false, true, $3)`,
    [warehouseRows.rows[0].id, supplier.rows[0].id, exchangeDeal.rows[0].id],
  );
  await pool.query(
    `INSERT INTO aircraft_refueling
       (refueling_date, product_type, supplier_id, buyer_id, warehouse_id,
        quantity_tonnes, is_draft)
     VALUES
       ('2026-01-23', 'kerosene', $1, $2, $3, 1.75, false),
       ('2026-01-24', 'kerosene', $1, $2, $4, 99, false)`,
    [supplier.rows[0].id, buyer.rows[0].id, allowedLikWarehouse.id, restrictedLikWarehouse.id],
  );
  await pool.query(
    `INSERT INTO movement
       (movement_date, movement_type, product_type, to_warehouse_id, quantity_tonnes, is_draft)
     VALUES
       ('2026-01-25', 'internal', 'kerosene', $1, 1.25, false),
       ('2026-01-26', 'internal', 'kerosene', $2, 77, false)`,
    [allowedLikWarehouse.id, restrictedLikWarehouse.id],
  );
  await pool.query(
    `INSERT INTO budget_income_expense
       (budget_month, sales_volume_tonnes, sales_revenue, total_expenses, net_profit, created_by_id)
     VALUES ('2026-01-01', 3.5, '900', '775', '125', $1)`,
    [registeredUser.id],
  );
  const dashboardPriceBasis = `dashboard-price-basis-${testSuffix}`;
  await pool.query(
    `INSERT INTO prices
       (product_type, counterparty_id, counterparty_type, counterparty_role, basis,
        price_values, date_from, date_to, currency, is_active)
     VALUES
       ('kerosene', $1, 'supplier', 'purchase', $2,
        ARRAY['123.45']::text[], '2026-01-01', '2026-12-31', 'RUB', true),
       ('pvkj', $1, 'supplier', 'purchase', $2,
        ARRAY['60']::text[], '2025-12-20', '2026-01-05', 'RUB', true),
       ('pvkj', $1, 'supplier', 'purchase', $2,
        ARRAY['80']::text[], '2026-01-31', '2026-02-05', 'RUB', true),
       ('diesel', $1, 'supplier', 'purchase', $2,
        ARRAY['999']::text[], '2025-12-01', '2025-12-31', 'RUB', true)`,
    [supplier.rows[0].id, dashboardPriceBasis],
  );
  const dashboardCounterpartyPriceBasis = `dashboard-counterparty-price-basis-${testSuffix}`;
  await pool.query(
    `INSERT INTO prices
       (product_type, counterparty_id, counterparty_type, counterparty_role, basis,
        price_values, date_from, date_to, currency, price_unit, is_active)
     VALUES
       ('kerosene', $1, 'wholesale', 'supplier', $3,
        ARRAY['150']::text[], '2026-01-01', '2026-12-31', 'RUB', 'tonne', true),
       ('kerosene', $2, 'refueling', 'buyer', $3,
        ARRAY['175']::text[], '2026-01-01', '2026-12-31', 'RUB', 'tonne', true)`,
    [supplier.rows[0].id, buyer.rows[0].id, dashboardCounterpartyPriceBasis],
  );
  const dashboardCarrier = await pool.query(
    "INSERT INTO logistics_carriers (name, is_active) VALUES ($1, true) RETURNING id, name",
    [`dashboard-carrier-${testSuffix}`],
  );
  const fleetVehicles = await pool.query(
    `INSERT INTO logistics_vehicles (carrier_id, reg_number, capacity_tonnes, is_active)
     VALUES ($1, $2, 10, true), ($1, $3, 10, true), ($1, $4, 10, true)
     RETURNING id, reg_number`,
    [dashboardCarrier.rows[0].id, `DASH-${testSuffix.slice(0, 4)}-1`, `DASH-${testSuffix.slice(0, 4)}-2`, `DASH-${testSuffix.slice(0, 4)}-3`],
  );
  const fleetFilterOptions = await api("/api/dashboard/widgets/custom/fleet-options");
  assert.equal(fleetFilterOptions.response.status, 200);
  assert.ok(fleetFilterOptions.body.carriers.some((carrier) => carrier.id === dashboardCarrier.rows[0].id));
  assert.ok(fleetFilterOptions.body.vehicles.some((vehicle) => vehicle.id === fleetVehicles.rows[0].id));
  const filteredFleetPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.fleet_load_by_carrier",
      visualization: "bar",
      config: {
        ...customConfig,
        carrierIds: [dashboardCarrier.rows[0].id],
        vehicleIds: [fleetVehicles.rows[0].id],
      },
    }),
  });
  assert.equal(filteredFleetPreview.response.status, 200);
  assert.equal(
    filteredFleetPreview.body.series.reduce((total, row) => total + row.vehicleCount, 0),
    1,
    "fleet selections must constrain the preview to the selected carrier and vehicle",
  );
  const fleetUnits = await pool.query(
    `INSERT INTO logistics_transport_units (carrier_id, vehicle_id, is_active)
     VALUES ($1, $2, true), ($1, $3, true), ($1, $4, true)
     RETURNING id, vehicle_id`,
    [dashboardCarrier.rows[0].id, ...fleetVehicles.rows.map((vehicle) => vehicle.id)],
  );
  await pool.query(
    `INSERT INTO logistics_vehicle_availability (vehicle_id, type, date_from, date_to)
     VALUES ($1, 'repair', '2026-01-10', '2026-01-20')`,
    [fleetVehicles.rows[1].id],
  );
  await pool.query(
    `INSERT INTO logistics_plan_routes
       (transport_unit_id, type, status, from_entity_name, to_entity_name, date_start, date_end,
        cargo_volume_tonnes, is_unplanned, is_late)
     VALUES ($1, 'route', 'manual', 'Аэропорт А', 'Аэропорт Б', '2026-01-12', '2026-01-13', 8, false, false),
            ($1, 'route', 'manual', 'Аэропорт А', 'Аэропорт Б', '2026-01-12', '2026-01-13', 4, false, false),
            ($1, 'route', 'manual', 'Аэропорт А', 'Аэропорт В', '2026-01-13', '2026-01-14', 3, false, false),
            (NULL, 'route', 'manual', 'Аэропорт В', 'Аэропорт Г', '2026-01-08', '2026-01-09', 2, true, true)`,
    [fleetUnits.rows[0].id],
  );
  const fleetLoadPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.fleet_load_by_carrier",
      visualization: "table",
      config: customConfig,
    }),
  });
  assert.equal(fleetLoadPreview.response.status, 200);
  assert.equal(fleetLoadPreview.body.startDate, "2026-01-01");
  assert.equal(fleetLoadPreview.body.endDate, "2026-01-31");
  const carrierLoad = fleetLoadPreview.body.series.find((row) => row.label === dashboardCarrier.rows[0].name);
  assert.ok(carrierLoad, JSON.stringify(fleetLoadPreview.body.series));
  assert.deepEqual(
    [carrierLoad.vehicleCount, carrierLoad.loadedVehicleCount, carrierLoad.idleVehicleCount,
      carrierLoad.repairVehicleCount],
    [3, 1, 1, 1],
  );
  assert.ok(Math.abs(carrierLoad.timeUtilizationPercent - (3 / 82 * 100)) < 1e-9);
  assert.ok(Math.abs(carrierLoad.capacityUtilizationPercent - (19 / 820 * 100)) < 1e-9);
  assert.equal(carrierLoad.routeCount, 3);
  assert.equal(carrierLoad.repairUnavailableHours, 11 * 24);
  const weeklyPlanPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.plan_route_count",
      visualization: "bar",
      config: { ...customConfig, groupBy: "week" },
    }),
  });
  assert.equal(weeklyPlanPreview.response.status, 200);
  assert.equal(weeklyPlanPreview.body.startDate, "2026-01-01");
  assert.equal(weeklyPlanPreview.body.endDate, "2026-01-31");
  assert.equal(weeklyPlanPreview.body.value, 4);
  const unplannedRoutesPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.unplanned_route_count",
      visualization: "table",
      config: customConfig,
    }),
  });
  assert.equal(unplannedRoutesPreview.response.status, 200);
  assert.equal(unplannedRoutesPreview.body.startDate, "2026-01-01");
  assert.equal(unplannedRoutesPreview.body.endDate, "2026-01-31");
  const lateUnplannedRoute = unplannedRoutesPreview.body.series.find((row) => row.label === "Аэропорт В → Аэропорт Г");
  assert.deepEqual([lateUnplannedRoute.periodStart, lateUnplannedRoute.periodEnd, lateUnplannedRoute.isLate], ["2026-01-08", "2026-01-09", true]);
  const weeklySummaryPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.weekly_plan_summary",
      visualization: "bar",
      config: customConfig,
    }),
  });
  assert.equal(weeklySummaryPreview.response.status, 200);
  assert.deepEqual(
    [
      weeklySummaryPreview.body.weeklyPlanSummary.loadedVehicleCount,
      weeklySummaryPreview.body.weeklyPlanSummary.plannedRouteCount,
      weeklySummaryPreview.body.weeklyPlanSummary.plannedVolumeTonnes,
      weeklySummaryPreview.body.weeklyPlanSummary.unplannedRoutes.length,
    ],
    [1, 3, 15, 1],
    "the combined logistics summary should report assigned vehicles, plan volume, and unscheduled routes",
  );
  const emptyUnplannedRoutesPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.unplanned_route_count",
      visualization: "table",
      config: { ...customConfig, from: "2099-12-01", to: "2099-12-31" },
    }),
  });
  assert.equal(emptyUnplannedRoutesPreview.response.status, 200);
  assert.deepEqual(emptyUnplannedRoutesPreview.body.series, [], "a period without unplanned routes should return an empty series");
  await pool.query(
    `INSERT INTO delivery_cost
       (carrier_id, from_entity_type, from_entity_id, from_location, to_entity_type,
        to_entity_id, to_location, cost_per_tonne, distance, transit_days, is_active)
     VALUES
       ($1, 'base', $2, 'Отправление А', 'base', $3, 'Назначение Б', 100, 50, 1, true),
       ($1, 'base', $2, 'Отправление В', 'base', $3, 'Назначение Г', 200, 100, 2, true)`,
    [dashboardCarrier.rows[0].id, bases.rows[0].id, bases.rows[1].id],
  );
  const comparisonCarrier = await pool.query(
    "INSERT INTO logistics_carriers (name, is_active) VALUES ($1, true) RETURNING id, name",
    [`dashboard-comparison-carrier-${testSuffix}`],
  );
  await pool.query(
    `INSERT INTO delivery_cost
       (carrier_id, from_entity_type, from_entity_id, from_location, to_entity_type,
        to_entity_id, to_location, cost_per_tonne, distance, transit_days, is_active)
     VALUES ($1, 'base', $2, 'Отправление А', 'base', $3, 'Назначение Б', 300, 75, 3, true)`,
    [comparisonCarrier.rows[0].id, bases.rows[0].id, bases.rows[1].id],
  );
  const previewBuilderSource = async (metricKey, builder) => api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey,
      visualization: "bar",
      config: {
        range: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        builder,
      },
    }),
  });
  const multiMeasurePreview = await previewBuilderSource("builder.opt", {
    dimension: "basis",
    measure: "amount",
    compareMeasures: ["profit"],
    aggregation: "sum",
    filters: [],
  });
  assert.equal(multiMeasurePreview.response.status, 200);
  assert.equal(multiMeasurePreview.body.value, 400, "the primary KPI value must not add comparison series");
  const basisAMeasures = multiMeasurePreview.body.series.filter((row) => row.label === bases.rows[0].name);
  assert.deepEqual(
    basisAMeasures.map((row) => [row.comparisonLabel, row.value]),
    [["Сумма, ₽", 100], ["Прибыль, ₽", 10]],
    "compatible indicators should appear as distinct chart series",
  );
  const incompatibleMeasurePreview = await previewBuilderSource("builder.opt", {
    dimension: "basis",
    measure: "amount",
    compareMeasures: ["volume"],
    aggregation: "sum",
    filters: [],
  });
  assert.equal(incompatibleMeasurePreview.response.status, 400,
    "measures with different units must be rejected instead of being combined");
  const multiMeasureLinePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "builder.opt",
      visualization: "line",
      config: {
        range: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        builder: {
          dimension: "basis",
          measure: "amount",
          compareMeasures: ["profit"],
          aggregation: "sum",
          filters: [],
        },
      },
    }),
  });
  assert.equal(multiMeasureLinePreview.response.status, 200);
  assert.equal(new Set(multiMeasureLinePreview.body.series.map((row) => row.comparisonLabel)).size, 2,
    "line previews must retain one named series for each selected measure");
  const multiMeasureWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Сумма и прибыль по базам",
      metricKey: "builder.opt",
      visualization: "line",
      defaultConfig: {
        builder: {
          dimension: "basis",
          measure: "amount",
          compareMeasures: ["profit"],
          aggregation: "sum",
          filters: [],
        },
      },
    }),
  });
  assert.equal(multiMeasureWidget.response.status, 201);
  const savedMultiMeasureData = await api(
    `/api/dashboard/widget/${multiMeasureWidget.body.widgetKey}?range=custom&from=2026-01-01&to=2026-01-31`,
  );
  assert.equal(savedMultiMeasureData.response.status, 200);
  assert.equal(savedMultiMeasureData.body.value, 400,
    "the saved dashboard KPI total should include only the primary measure");
  const savedBasisAMeasures = savedMultiMeasureData.body.series.filter((row) => row.label === bases.rows[0].name);
  assert.deepEqual(
    savedBasisAMeasures.map((row) => [row.comparisonLabel, row.value]),
    [["Сумма, ₽", 100], ["Прибыль, ₽", 10]],
    "the saved dashboard widget should preserve both separately labeled measure series",
  );
  const priceCountPreview = await previewBuilderSource("builder.prices", {
    dimension: "product",
    aggregation: "count",
    filters: [{ field: "basis", operator: "eq", value: dashboardPriceBasis }],
  });
  assert.equal(priceCountPreview.response.status, 200);
  assert.equal(priceCountPreview.body.value, 3, "price records must be included when their validity intervals overlap the selected period");
  assert.deepEqual(
    Object.fromEntries(priceCountPreview.body.series.map((row) => [row.label, row.value])),
    { kerosene: 1, pvkj: 2 },
    "prices outside the selected validity period must be excluded",
  );
  const supplierPriceGrouping = await previewBuilderSource("builder.prices", {
    dimension: "supplier",
    aggregation: "count",
    filters: [{ field: "basis", operator: "eq", value: dashboardCounterpartyPriceBasis }],
  });
  assert.equal(supplierPriceGrouping.response.status, 200);
  assert.deepEqual(
    Object.fromEntries(supplierPriceGrouping.body.series.map((row) => [row.label, row.value])),
    { [supplier.rows[0].name]: 1, "Не указано": 1 },
    "supplier grouping should resolve supplier-role prices and not misidentify buyer counterparty IDs",
  );
  const buyerPriceGrouping = await previewBuilderSource("builder.prices", {
    dimension: "buyer",
    aggregation: "count",
    filters: [{ field: "basis", operator: "eq", value: dashboardCounterpartyPriceBasis }],
  });
  assert.equal(buyerPriceGrouping.response.status, 200);
  assert.deepEqual(
    Object.fromEntries(buyerPriceGrouping.body.series.map((row) => [row.label, row.value])),
    { "Не указано": 1, [buyer.rows[0].name]: 1 },
    "buyer grouping should resolve buyer-role prices across counterparty types",
  );
  const unsafePriceDimension = await previewBuilderSource("builder.prices", {
    dimension: "counterpartyId",
    aggregation: "count",
    filters: [{ field: "basis", operator: "eq", value: dashboardCounterpartyPriceBasis }],
  });
  assert.equal(unsafePriceDimension.response.status, 400, "price grouping must reject fields outside its predefined dimensions");
  const priceAveragePreview = await previewBuilderSource("builder.prices", {
    dimension: "product",
    measure: "price",
    aggregation: "average",
    filters: [
      { field: "currency", operator: "eq", value: "RUB" },
      { field: "priceUnit", operator: "eq", value: "tonne" },
      { field: "basis", operator: "eq", value: dashboardPriceBasis },
    ],
  });
  assert.equal(priceAveragePreview.response.status, 200);
  assert.deepEqual(
    Object.fromEntries(priceAveragePreview.body.series.map((row) => [row.label, row.value])),
    { kerosene: 123.45, pvkj: 70 },
    "average prices should only combine matching currency values",
  );
  const unsafePriceSum = await previewBuilderSource("builder.prices", {
    dimension: "product",
    measure: "price",
    aggregation: "sum",
    filters: [
      { field: "currency", operator: "eq", value: "RUB" },
      { field: "priceUnit", operator: "eq", value: "tonne" },
      { field: "basis", operator: "eq", value: dashboardPriceBasis },
    ],
  });
  assert.equal(unsafePriceSum.response.status, 400, "price sums are not a supported aggregate");
  const priceOutOfPeriod = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "builder.prices",
      visualization: "bar",
      config: {
        range: "custom",
        from: "2025-11-01",
        to: "2025-11-30",
        builder: {
          dimension: "product",
          aggregation: "count",
          filters: [{ field: "basis", operator: "eq", value: dashboardPriceBasis }],
        },
      },
    }),
  });
  assert.equal(priceOutOfPeriod.response.status, 200);
  assert.deepEqual(priceOutOfPeriod.body.series, [], "price intervals outside the selected period must not appear");
  const deliveryCountPreview = await previewBuilderSource("builder.delivery", {
    dimension: "carrier",
    aggregation: "count",
    filters: [{ field: "carrier", operator: "eq", value: dashboardCarrier.rows[0].name }],
  });
  assert.equal(deliveryCountPreview.response.status, 200);
  assert.equal(deliveryCountPreview.body.value, 2, "delivery counts should only include active tariffs and carriers");
  const deliveryAveragePreview = await previewBuilderSource("builder.delivery", {
    dimension: "carrier",
    measure: "costPerTonne",
    aggregation: "average",
    filters: [{ field: "carrier", operator: "eq", value: dashboardCarrier.rows[0].name }],
  });
  assert.equal(deliveryAveragePreview.response.status, 200);
  assert.equal(deliveryAveragePreview.body.series.find((row) => row.label === dashboardCarrier.rows[0].name)?.value, 150);
  const deliveryRouteAveragePreview = await previewBuilderSource("builder.delivery", {
    dimension: "route",
    measure: "costPerTonne",
    aggregation: "average",
    filters: [],
  });
  assert.equal(deliveryRouteAveragePreview.response.status, 200);
  assert.equal(
    deliveryRouteAveragePreview.body.series.find((row) => row.label === "Отправление А → Назначение Б")?.value,
    200,
    "route grouping should combine tariffs for the same origin and destination across carriers",
  );
  const deliveryCarrierComparisonPreview = await previewBuilderSource("builder.delivery", {
    dimension: "route",
    compareBy: "carrier",
    measure: "costPerTonne",
    aggregation: "average",
    filters: [],
  });
  assert.equal(deliveryCarrierComparisonPreview.response.status, 200);
  assert.deepEqual(
    Object.fromEntries(deliveryCarrierComparisonPreview.body.series
      .filter((row) => row.label === "Отправление А → Назначение Б")
      .map((row) => [row.comparisonLabel, row.value])),
    {
      [dashboardCarrier.rows[0].name]: 100,
      [comparisonCarrier.rows[0].name]: 300,
    },
    "route comparison should show each carrier's average tariff for the same route",
  );
  const deliveryCarrierComparisonCount = await previewBuilderSource("builder.delivery", {
    dimension: "route",
    compareBy: "carrier",
    aggregation: "count",
    filters: [],
  });
  assert.equal(deliveryCarrierComparisonCount.response.status, 200);
  assert.deepEqual(
    Object.fromEntries(deliveryCarrierComparisonCount.body.series
      .filter((row) => row.label === "Отправление А → Назначение Б")
      .map((row) => [row.comparisonLabel, row.value])),
    {
      [dashboardCarrier.rows[0].name]: 1,
      [comparisonCarrier.rows[0].name]: 1,
    },
    "route comparison should count each carrier's tariffs independently",
  );
  const invalidDeliveryComparison = await previewBuilderSource("builder.delivery", {
    dimension: "carrier",
    compareBy: "carrier",
    aggregation: "count",
    filters: [],
  });
  assert.equal(invalidDeliveryComparison.response.status, 400, "carrier comparison must require route grouping");
  const deliveryRouteCountByCarrierPreview = await previewBuilderSource("builder.delivery", {
    dimension: "route",
    aggregation: "count",
    filters: [{ field: "carrier", operator: "eq", value: dashboardCarrier.rows[0].name }],
  });
  assert.equal(deliveryRouteCountByCarrierPreview.response.status, 200);
  assert.deepEqual(
    Object.fromEntries(deliveryRouteCountByCarrierPreview.body.series.map((row) => [row.label, row.value])),
    { "Отправление А → Назначение Б": 1, "Отправление В → Назначение Г": 1 },
    "carrier filtering should limit the route groups to that carrier's tariffs",
  );
  await pool.query("UPDATE delivery_cost SET is_active = false WHERE carrier_id = $1", [comparisonCarrier.rows[0].id]);
  await pool.query("UPDATE logistics_carriers SET is_active = false WHERE id = $1", [comparisonCarrier.rows[0].id]);
  const unsafeDeliverySum = await previewBuilderSource("builder.delivery", {
    dimension: "carrier",
    measure: "costPerTonne",
    aggregation: "sum",
    filters: [{ field: "carrier", operator: "eq", value: dashboardCarrier.rows[0].name }],
  });
  assert.equal(unsafeDeliverySum.response.status, 400, "tariff sums are not a supported aggregate");
  const exchangeDealsBuilderPreview = await previewBuilderSource("builder.exchange_deals", {
    dimension: "seller",
    measure: "volume",
    aggregation: "sum",
    filters: [{ field: "received", operator: "eq", value: "Да" }],
  });
  assert.equal(exchangeDealsBuilderPreview.response.status, 200);
  assert.equal(exchangeDealsBuilderPreview.body.value, 4.25);
  const abroadBuilderPreview = await previewBuilderSource("builder.abroad", {
    dimension: "country",
    measure: "volume",
    aggregation: "sum",
    filters: [{ field: "product", operator: "eq", value: "kerosene" }],
  });
  assert.equal(abroadBuilderPreview.response.status, 200);
  assert.equal(abroadBuilderPreview.body.value, 1.5);
  const movementBuilderPreview = await previewBuilderSource("builder.movement", {
    dimension: "type",
    measure: "volume",
    aggregation: "sum",
    filters: [],
  });
  assert.equal(movementBuilderPreview.response.status, 200);
  assert.equal(movementBuilderPreview.body.value, 2.5);
  const logisticsBuilderPreview = await previewBuilderSource("builder.logistics", {
    dimension: "status",
    aggregation: "count",
    filters: [],
  });
  assert.equal(logisticsBuilderPreview.response.status, 200);
  assert.equal(logisticsBuilderPreview.body.value, 4);
  const advancesBuilderPreview = await previewBuilderSource("builder.exchange_advances", {
    dimension: "seller",
    measure: "amount",
    aggregation: "sum",
    filters: [{ field: "description", operator: "contains", value: "Тестовый" }],
  });
  assert.equal(advancesBuilderPreview.response.status, 200);
  assert.equal(advancesBuilderPreview.body.value, 75);
  const foreignCards = await pool.query(
    `INSERT INTO storage_cards (name, currency, current_balance, is_active)
     VALUES ($1, 'USD', 500, true), ($2, 'EUR', 700, true)
     RETURNING id, name, currency`,
    [`dashboard-card-usd-${testSuffix}`, `dashboard-card-eur-${testSuffix}`],
  );
  await pool.query(
    `INSERT INTO storage_card_transactions
       (storage_card_id, transaction_type, quantity, currency, balance_after, transaction_date)
     VALUES ($1, 'income', 500, 'USD', 500, '2026-01-10'),
            ($2, 'income', 700, 'EUR', 700, '2026-01-11')`,
    [foreignCards.rows[0].id, foreignCards.rows[1].id],
  );
  const dashboardEquipment = await pool.query(
    `INSERT INTO equipments
       (name, current_balance_tonnes, pvkj_balance_tonnes, is_active)
     VALUES ($1, 3, 1.25, 'true') RETURNING id`,
    [`dashboard-equipment-${testSuffix}`],
  );
  await pool.query(
    `INSERT INTO warehouses_equipment (warehouse_id, equipment_id)
     VALUES ($1, $2)`,
    [warehouseRows.rows[0].id, dashboardEquipment.rows[0].id],
  );
  await pool.query(
    `INSERT INTO equipment_transactions
       (equipment_id, transaction_type, product_type, quantity_tonnes, sum, transaction_date)
     VALUES ($1, 'receipt', 'kerosene', 1.25, 125, '2026-01-15')`,
    [dashboardEquipment.rows[0].id],
  );
  const exchangeStations = await pool.query(
    "INSERT INTO railway_stations (name) VALUES ($1), ($2) RETURNING id, name",
    [`dashboard-station-from-${testSuffix}`, `dashboard-station-to-${testSuffix}`],
  );
  const exchangeTariff = await pool.query(
    `INSERT INTO railway_tariffs (from_station_id, to_station_id, price_per_ton, zone_name, is_active)
     VALUES ($1, $2, 321.50, 'Тестовая зона', true)
     RETURNING id`,
    [exchangeStations.rows[0].id, exchangeStations.rows[1].id],
  );
  const recordsCatalog = await api("/api/dashboard/widgets/custom/catalog");
  assert.ok(recordsCatalog.body.some((item) => item.key === "records.opt"));
  assert.ok(recordsCatalog.body.some((item) => item.key === "records.warehouse"));
  for (const key of [
    "records.movement",
    "records.exchange_deals",
    "records.exchange_railway",
    "records.abroad_advances",
    "records.budget",
    "records.prices",
    "records.counterparties",
    "records.delivery",
    "records.lik_refueling",
    "records.lik_movement",
    "records.equipment",
  ]) {
    assert.ok(recordsCatalog.body.some((item) => item.key === key), `catalog should expose ${key} to its permitted role`);
  }
  assert.equal(recordsCatalog.body.some((item) => item.key === "records.finance"), false);
  assert.equal(recordsCatalog.body.some((item) => item.key === "records.reports"), false);
  const newRecordSources = [
    ["records.movement", "volume"],
    ["records.exchange_deals", "volume"],
    ["records.exchange_railway", "price"],
    ["records.abroad_advances", "currency"],
    ["records.budget", "netProfit"],
    ["records.prices", "price"],
    ["records.counterparties", "name"],
    ["records.delivery", "carrier"],
    ["records.lik_refueling", "warehouse"],
    ["records.lik_movement", "volume"],
    ["records.equipment", "equipment"],
  ];
  for (const [metricKey, field] of newRecordSources) {
    const preview = await api("/api/dashboard/widgets/custom/preview", {
      method: "POST",
      body: JSON.stringify({
        metricKey,
        visualization: "table",
        config: { range: "custom", from: "2999-01-01", to: "2999-01-31", rowLimit: 5, visibleFields: [field] },
      }),
    });
    assert.equal(preview.response.status, 200, `${metricKey} should be queryable by a permitted user`);
    assert.deepEqual(preview.body.columns, [{ key: field, label: recordsCatalog.body.find((item) => item.key === metricKey).fields.find((item) => item.key === field).label }]);
    assert.ok(Array.isArray(preview.body.records));
    assert.ok(preview.body.records.length <= 5);
    assert.ok(preview.body.records.every((record) => Object.keys(record).join(",") === field));
    if (!["records.counterparties", "records.delivery", "records.exchange_railway"].includes(metricKey)) {
      assert.equal(preview.body.records.length, 0, `${metricKey} should return an empty result for a period without data`);
    }
  }
  const exchangeRailwayRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.exchange_railway",
      visualization: "table",
      config: { rowLimit: 10, visibleFields: ["from", "to", "zone", "price"] },
    }),
  });
  assert.ok(exchangeRailwayRecords.body.records.some((record) =>
    record.from === exchangeStations.rows[0].name
      && record.to === exchangeStations.rows[1].name
      && record.price === "321.50"));
  await pool.query("UPDATE railway_tariffs SET is_active = false WHERE id = $1", [exchangeTariff.rows[0].id]);
  const emptyExchangeRailwayRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.exchange_railway",
      visualization: "table",
      config: { rowLimit: 10, visibleFields: ["from"] },
    }),
  });
  assert.deepEqual(emptyExchangeRailwayRecords.body.records, []);

  const normalMovementRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.movement",
      visualization: "table",
      config: { range: "custom", from: "2026-01-01", to: "2026-01-31", rowLimit: 50, visibleFields: ["volume"] },
    }),
  });
  assert.ok(normalMovementRecords.body.records.some((record) => Number(record.volume) === 2.5));
  assert.equal(normalMovementRecords.body.records.some((record) => Number(record.volume) === 4.25), false,
    "the movement created by an exchange deal must not be counted as a second movement");
  const exchangeDealRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.exchange_deals",
      visualization: "table",
      config: { range: "custom", from: "2026-01-01", to: "2026-01-31", rowLimit: 50, visibleFields: ["number", "volume"] },
    }),
  });
  assert.ok(exchangeDealRecords.body.records.some((record) => record.number === `dashboard-exchange-${testSuffix}`));

  const likRefuelingRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.lik_refueling",
      visualization: "table",
      config: { range: "custom", from: "2026-01-01", to: "2026-01-31", rowLimit: 50, visibleFields: ["warehouse", "volume"] },
    }),
  });
  assert.ok(likRefuelingRecords.body.records.some((record) => record.warehouse === allowedLikWarehouse.name));
  assert.equal(likRefuelingRecords.body.records.some((record) => record.volume === "99"), false,
    "LIK refueling records must exclude restricted warehouses");
  const likMovementRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.lik_movement",
      visualization: "table",
      config: { range: "custom", from: "2026-01-01", to: "2026-01-31", rowLimit: 50, visibleFields: ["volume"] },
    }),
  });
  assert.ok(likMovementRecords.body.records.some((record) => Number(record.volume) === 1.25));
  assert.equal(likMovementRecords.body.records.some((record) => Number(record.volume) === 77), false,
    "LIK movements must exclude inaccessible warehouses");
  const budgetRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.budget",
      visualization: "table",
      config: { range: "custom", from: "2026-01-01", to: "2026-01-31", rowLimit: 5, visibleFields: ["netProfit"] },
    }),
  });
  assert.equal(budgetRecords.body.records[0].netProfit, "125");
  const priceRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.prices",
      visualization: "table",
      config: { range: "custom", from: "2026-01-01", to: "2026-01-31", rowLimit: 20, visibleFields: ["price", "currency"] },
    }),
  });
  assert.ok(priceRecords.body.records.some((record) => record.price === "123.45" && record.currency === "RUB"));
  const foreignAdvanceBalances = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "abroad.advance_balance_by_card_currency", visualization: "bar", config: {} }),
  });
  assert.ok(foreignAdvanceBalances.body.series.some((row) => row.label === `${foreignCards.rows[0].name} · USD` && row.value === 500));
  assert.ok(foreignAdvanceBalances.body.series.some((row) => row.label === `${foreignCards.rows[1].name} · EUR` && row.value === 700));

  for (const metricKey of [
    "movement.volume_tonnes",
    "exchange_deals.volume_tonnes",
    "budget.net_profit",
    "counterparties.margin_percent",
    "delivery.average_cost_per_tonne",
    "abroad.advance_balance_by_card_currency",
    "prices.active_price_count",
    "lik_refueling.volume_tonnes",
    "lik_movement.volume_tonnes",
    "equipment.stock_tonnes",
  ]) {
    const preview = await api("/api/dashboard/widgets/custom/preview", {
      method: "POST",
      body: JSON.stringify({
        metricKey,
        visualization: "bar",
        config: { range: "custom", from: "2026-01-01", to: "2026-01-31" },
      }),
    });
    assert.equal(preview.response.status, 200, `${metricKey} should return a safe preview`);
    assert.ok(Array.isArray(preview.body.series), `${metricKey} should return a series, including when empty`);
  }
  const marginByCounterparty = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "counterparties.margin_percent",
      visualization: "bar",
      config: { range: "custom", from: "2026-01-01", to: "2026-01-31" },
    }),
  });
  const buyerMargin = marginByCounterparty.body.series.find((row) => row.label === `dashboard-buyer-${testSuffix}`);
  assert.equal(buyerMargin?.numerator, 120);
  assert.equal(buyerMargin?.denominator, 600);
  assert.equal(buyerMargin?.value, 20, "margin must divide summed profit by summed sales across both sources");
  const selectedBuyerMargin = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "counterparties.margin_percent",
      visualization: "bar",
      config: {
        range: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        counterpartyKeys: [`customer:${buyer.rows[0].id}`],
      },
    }),
  });
  assert.equal(selectedBuyerMargin.response.status, 200);
  assert.deepEqual(selectedBuyerMargin.body.series.map((row) => row.label), [`dashboard-buyer-${testSuffix}`]);
  assert.equal(selectedBuyerMargin.body.series[0].value, 20);
  const movementVolume = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "movement.volume_tonnes", visualization: "bar", config: { range: "custom", from: "2026-01-01", to: "2026-01-31" } }),
  });
  assert.equal(movementVolume.body.value, 2.5, "exchange-linked movement must be excluded from ordinary movement totals");
  const exchangeVolume = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "exchange_deals.volume_tonnes", visualization: "bar", config: { range: "custom", from: "2026-01-01", to: "2026-01-31" } }),
  });
  assert.equal(exchangeVolume.body.value, 4.25);
  const likMovementVolume = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "lik_movement.volume_tonnes", visualization: "bar", config: { range: "custom", from: "2026-01-01", to: "2026-01-31" } }),
  });
  assert.equal(likMovementVolume.body.value, 1.25, "LIK totals must exclude inaccessible warehouse activity");
  const likRefuelingVolume = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "lik_refueling.volume_tonnes", visualization: "bar", config: { range: "custom", from: "2026-01-01", to: "2026-01-31" } }),
  });
  assert.equal(likRefuelingVolume.body.value, 1.75);
  const equipmentStock = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "equipment.stock_tonnes", visualization: "kpi", config: {} }),
  });
  assert.equal(equipmentStock.body.value, 4.25);
  const deliveryAverage = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "delivery.average_cost_per_tonne", visualization: "kpi", config: {} }),
  });
  assert.equal(deliveryAverage.body.value, 150);
  const budgetProfit = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "budget.net_profit", visualization: "bar", config: { range: "custom", from: "2026-01-01", to: "2026-01-31" } }),
  });
  assert.equal(budgetProfit.body.value, 125);
  await pool.query("UPDATE customers SET is_active = false WHERE id = $1", [buyer.rows[0].id]);
  await pool.query("UPDATE suppliers SET is_active = false WHERE id = $1", [supplier.rows[0].id]);
  await pool.query("UPDATE customers SET is_active = false WHERE id = $1", [secondPriceBuyer.rows[0].id]);
  await pool.query("UPDATE suppliers SET is_active = false WHERE id = $1", [secondPriceSupplier.rows[0].id]);
  const emptyCounterparties = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "records.counterparties", visualization: "table", config: { rowLimit: 10, visibleFields: ["name"] } }),
  });
  assert.deepEqual(emptyCounterparties.body.records, []);
  await pool.query("UPDATE delivery_cost SET is_active = false WHERE carrier_id = $1", [dashboardCarrier.rows[0].id]);
  await pool.query("UPDATE logistics_carriers SET is_active = false WHERE id = $1", [dashboardCarrier.rows[0].id]);
  const emptyDeliveryAverage = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "delivery.average_cost_per_tonne", visualization: "kpi", config: {} }),
  });
  assert.deepEqual(emptyDeliveryAverage.body.series, []);
  const emptyDeliveryRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "records.delivery", visualization: "table", config: { rowLimit: 5, visibleFields: ["carrier"] } }),
  });
  assert.deepEqual(emptyDeliveryRecords.body.records, []);
  await pool.query("UPDATE storage_cards SET is_active = false WHERE id = ANY($1::uuid[])", [
    foreignCards.rows.map((card) => card.id),
  ]);
  const emptyForeignAdvances = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "abroad.advance_balance_by_card_currency", visualization: "bar", config: {} }),
  });
  assert.deepEqual(emptyForeignAdvances.body.series, []);
  await pool.query("UPDATE prices SET is_active = false WHERE counterparty_id = $1", [supplier.rows[0].id]);
  await pool.query("UPDATE prices SET is_active = false WHERE basis = $1", [dashboardCounterpartyPriceBasis]);
  const emptyPrices = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "records.prices", visualization: "table", config: { rowLimit: 5, visibleFields: ["price"] } }),
  });
  assert.deepEqual(emptyPrices.body.records, []);
  const emptyActivePriceCount = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "prices.active_price_count", visualization: "kpi", config: {} }),
  });
  assert.equal(emptyActivePriceCount.body.value, 0);
  await pool.query("DELETE FROM warehouses_equipment WHERE equipment_id = $1", [dashboardEquipment.rows[0].id]);
  const emptyEquipmentStock = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "equipment.stock_tonnes", visualization: "kpi", config: {} }),
  });
  assert.deepEqual(emptyEquipmentStock.body.series, []);
  const emptyEquipmentRecords = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "records.equipment", visualization: "table", config: { rowLimit: 5, visibleFields: ["equipment"] } }),
  });
  assert.deepEqual(emptyEquipmentRecords.body.records, []);

  const movementOnlyRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-movement-only-${randomUUID()}`, ["movement.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [movementOnlyRole.rows[0].id, registeredUser.id]);
  const movementOnlyCatalog = await api("/api/dashboard/widgets/custom/catalog");
  assert.ok(movementOnlyCatalog.body.some((item) => item.key === "records.movement"));
  assert.ok(movementOnlyCatalog.body.some((item) => item.key === "builder.movement"));
  assert.equal(movementOnlyCatalog.body.some((item) => item.key === "builder.exchange_deals"), false);
  assert.equal(movementOnlyCatalog.body.some((item) => item.key === "records.exchange_deals"), false);
  assert.equal(movementOnlyCatalog.body.some((item) => item.key === "records.lik_movement"), false);
  const deniedExchangePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "records.exchange_deals", visualization: "table", config: { rowLimit: 5, visibleFields: ["number"] } }),
  });
  assert.equal(deniedExchangePreview.response.status, 403);
  assert.equal(movementOnlyCatalog.body.some((item) => item.key === "builder.opt"), false);
  assert.equal(movementOnlyCatalog.body.some((item) => item.key === "builder.prices"), false);
  assert.equal(movementOnlyCatalog.body.some((item) => item.key === "builder.delivery"), false);
  const deniedPriceCounterpartyOptions = await api("/api/dashboard/widgets/custom/prices-counterparties");
  assert.equal(deniedPriceCounterpartyOptions.response.status, 403,
    "price counterparty options must require prices.view");
  for (const [metricKey, field] of [["builder.prices", "supplier"], ["builder.delivery", "carrier"]]) {
    const deniedCatalogPreview = await api("/api/dashboard/widgets/custom/preview", {
      method: "POST",
      body: JSON.stringify({
        metricKey,
        visualization: "bar",
        config: {
          range: "custom",
          from: "2026-01-01",
          to: "2026-01-31",
          builder: { dimension: field, aggregation: "count", filters: [] },
        },
      }),
    });
    assert.equal(deniedCatalogPreview.response.status, 403, `${metricKey} must require its section permission`);
  }
  const deniedBuilderPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "builder.opt",
      visualization: "bar",
      config: {
        range: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        builder: { dimension: "basis", measure: "amount", aggregation: "sum", filters: [] },
      },
    }),
  });
  assert.equal(deniedBuilderPreview.response.status, 403);
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [customMetricRole.rows[0].id, registeredUser.id]);
  const builderCatalog = await api("/api/dashboard/widgets/custom/catalog");
  const priceBuilderDefinition = builderCatalog.body.find((item) => item.key === "builder.prices");
  assert.ok(priceBuilderDefinition?.fields.some((field) => field.key === "supplier" && field.kind === "dimension"));
  assert.ok(priceBuilderDefinition?.fields.some((field) => field.key === "buyer" && field.kind === "dimension"));
  await pool.query("UPDATE suppliers SET is_active = true WHERE id = $1", [supplier.rows[0].id]);
  await pool.query("UPDATE suppliers SET is_active = true WHERE id = $1", [secondPriceSupplier.rows[0].id]);
  await pool.query("UPDATE customers SET is_active = true WHERE id = $1", [buyer.rows[0].id]);
  await pool.query("UPDATE customers SET is_active = true WHERE id = $1", [secondPriceBuyer.rows[0].id]);
  await pool.query(
    `INSERT INTO prices
       (product_type, counterparty_id, counterparty_type, counterparty_role, basis,
        price_values, date_from, date_to, currency, price_unit, is_active)
     VALUES
       ('kerosene', $1, 'wholesale', 'supplier', $5, ARRAY['155']::text[], '2026-01-01', '2026-12-31', 'RUB', 'tonne', true),
       ('kerosene', $2, 'wholesale', 'supplier', $5, ARRAY['165']::text[], '2026-01-01', '2026-01-05', 'RUB', 'tonne', true),
       ('kerosene', $2, 'wholesale', 'supplier', $5, ARRAY['999']::text[], '2026-01-01', '2026-12-31', 'USD', 'tonne', true),
       ('kerosene', $2, 'wholesale', 'supplier', $5, ARRAY['888']::text[], '2025-12-01', '2025-12-31', 'RUB', 'tonne', true),
       ('kerosene', $3, 'refueling', 'buyer', $5, ARRAY['175']::text[], '2026-01-01', '2026-12-31', 'RUB', 'tonne', true),
       ('kerosene', $4, 'refueling', 'buyer', $5, ARRAY['185']::text[], '2026-01-01', '2026-12-31', 'RUB', 'tonne', true)`,
    [
      supplier.rows[0].id,
      secondPriceSupplier.rows[0].id,
      buyer.rows[0].id,
      secondPriceBuyer.rows[0].id,
      dashboardCounterpartyPriceBasis,
    ],
  );
  const priceCounterpartyOptions = await api("/api/dashboard/widgets/custom/prices-counterparties");
  assert.equal(priceCounterpartyOptions.response.status, 200);
  assert.ok(priceCounterpartyOptions.body.suppliers.some((item) => item.id === supplier.rows[0].id));
  assert.ok(priceCounterpartyOptions.body.suppliers.some((item) => item.id === secondPriceSupplier.rows[0].id));
  assert.ok(priceCounterpartyOptions.body.buyers.some((item) => item.id === buyer.rows[0].id));
  assert.ok(priceCounterpartyOptions.body.buyers.some((item) => item.id === secondPriceBuyer.rows[0].id));
  const multiSupplierPricePreview = await previewBuilderSource("builder.prices", {
    dimension: "product",
    aggregation: "count",
    filters: [
      { field: "basis", operator: "eq", value: dashboardCounterpartyPriceBasis },
      { field: "supplier", operator: "eq", values: [supplier.rows[0].id, secondPriceSupplier.rows[0].id] },
      { field: "currency", operator: "eq", value: "RUB" },
      { field: "priceUnit", operator: "eq", value: "tonne" },
    ],
  });
  assert.equal(multiSupplierPricePreview.response.status, 200);
  assert.equal(multiSupplierPricePreview.body.value, 2,
    "multiple supplier selection must combine with currency, price unit, and validity period filters");
  const multiBuyerPricePreview = await previewBuilderSource("builder.prices", {
    dimension: "product",
    aggregation: "count",
    filters: [
      { field: "basis", operator: "eq", value: dashboardCounterpartyPriceBasis },
      { field: "buyer", operator: "eq", values: [buyer.rows[0].id, secondPriceBuyer.rows[0].id] },
      { field: "currency", operator: "eq", value: "RUB" },
      { field: "priceUnit", operator: "eq", value: "tonne" },
    ],
  });
  assert.equal(multiBuyerPricePreview.response.status, 200);
  assert.equal(multiBuyerPricePreview.body.value, 2,
    "multiple buyer selection must use buyer-role counterparties only");
  assert.ok(builderCatalog.body.some((item) => item.key === "builder.opt"
    && item.fields.some((field) => field.key === "amount" && field.kind === "measure")));
  const builderConfig = {
    range: "custom",
    from: "2026-01-01",
    to: "2026-01-31",
    compareFrom: "2025-12-01",
    compareTo: "2025-12-31",
    groupBy: "month",
    builder: {
      dimension: "basis",
      measure: "amount",
      aggregation: "sum",
      filters: [{ field: "buyer", operator: "contains", value: `dashboard-buyer-${testSuffix}` }],
    },
  };
  const builderPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "builder.opt", visualization: "bar", config: builderConfig }),
  });
  assert.equal(builderPreview.response.status, 200);
  assert.equal(builderPreview.body.value, 400, "the selected buyer filter should only include matching January deals");
  assert.equal(builderPreview.body.previousPeriod.value, 50, "comparison should apply the same builder filters to its own dates");
  const averageBuilderPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "builder.opt",
      visualization: "line",
      config: {
        range: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        groupBy: "month",
        builder: {
          dimension: "date",
          measure: "volume",
          aggregation: "average",
          filters: builderConfig.builder.filters,
        },
      },
    }),
  });
  assert.equal(averageBuilderPreview.response.status, 200);
  assert.equal(averageBuilderPreview.body.series[0]?.value, 2);
  const countBuilderPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "builder.opt",
      visualization: "bar",
      config: {
        range: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        groupBy: "month",
        builder: {
          dimension: "date",
          aggregation: "count",
          filters: builderConfig.builder.filters,
        },
      },
    }),
  });
  assert.equal(countBuilderPreview.response.status, 200);
  assert.equal(countBuilderPreview.body.series[0]?.value, 2);
  const invalidBuilderPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "builder.opt",
      visualization: "bar",
      config: {
        ...builderConfig,
        builder: {
          ...builderConfig.builder,
          dimension: "opt.sale_amount",
          filters: [{ field: "profit", operator: "gte", value: "1; DROP TABLE opt" }],
        },
      },
    }),
  });
  assert.equal(invalidBuilderPreview.response.status, 400);
  const builderWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "ОПТ по базам",
      metricKey: "builder.opt",
      visualization: "bar",
      defaultConfig: {
        groupBy: "month",
        builder: builderConfig.builder,
      },
    }),
  });
  assert.equal(builderWidget.response.status, 201);
  assert.deepEqual(builderWidget.body.defaultConfig.builder, builderConfig.builder);
  const savedBuilderData = await api(
    `/api/dashboard/widget/${builderWidget.body.widgetKey}?range=custom&from=2026-01-01&to=2026-01-31`,
  );
  assert.equal(savedBuilderData.response.status, 200);
  assert.equal(savedBuilderData.body.value, 400, "saved grouping and filters should drive the widget data");
  const exchangeDealsBuilderWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Объём полученных сделок Биржи",
      metricKey: "builder.exchange_deals",
      visualization: "bar",
      defaultConfig: {
        range: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        builder: {
          dimension: "seller",
          measure: "volume",
          aggregation: "sum",
          filters: [{ field: "received", operator: "eq", value: "Да" }],
        },
      },
    }),
  });
  assert.equal(exchangeDealsBuilderWidget.response.status, 201);
  const savedExchangeDealsData = await api(
    `/api/dashboard/widget/${exchangeDealsBuilderWidget.body.widgetKey}?range=custom&from=2026-01-01&to=2026-01-31`,
  );
  assert.equal(savedExchangeDealsData.response.status, 200);
  assert.equal(savedExchangeDealsData.body.value, 4.25);
  const recordsPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.opt",
      visualization: "table",
      config: { rowLimit: 1, visibleFields: ["buyer"] },
    }),
  });
  assert.equal(recordsPreview.response.status, 200);
  assert.equal(recordsPreview.body.records.length, 1);
  assert.deepEqual(recordsPreview.body.columns, [{ key: "buyer", label: "Покупатель" }]);
  assert.deepEqual(Object.keys(recordsPreview.body.records[0]), ["buyer"]);
  const invalidRecordField = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.opt",
      visualization: "table",
      config: { rowLimit: 1000, visibleFields: ["supplier_id"] },
    }),
  });
  assert.equal(invalidRecordField.response.status, 400);
  const invalidRecordVisualization = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.opt",
      visualization: "line",
      config: { rowLimit: 5, visibleFields: ["buyer"] },
    }),
  });
  assert.equal(invalidRecordVisualization.response.status, 400);
  const warehouseRecordsPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "records.warehouse",
      visualization: "table",
      config: { rowLimit: 50, visibleFields: ["warehouse", "quantity"] },
    }),
  });
  assert.equal(warehouseRecordsPreview.response.status, 200);
  assert.ok(
    warehouseRecordsPreview.body.records.some((record) => record.warehouse === allowedLikWarehouse.name),
    "warehouse records should include the permitted LIK warehouse",
  );
  assert.equal(
    warehouseRecordsPreview.body.records.some((record) => record.warehouse === restrictedLikWarehouse.name),
    false,
    "warehouse records must exclude restricted LIK warehouses with selected fields and row limit",
  );
  const recentRecordsWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Последние сделки",
      metricKey: "records.opt",
      visualization: "table",
      defaultConfig: { rowLimit: 1, visibleFields: ["buyer"] },
    }),
  });
  assert.equal(recentRecordsWidget.response.status, 201);
  assert.equal(recentRecordsWidget.body.defaultConfig.recordMetricKey, undefined);
  assert.equal(recentRecordsWidget.body.defaultConfig.chartType, undefined);
  assert.equal(recentRecordsWidget.body.defaultConfig.chartVisible, undefined);
  const recentRecordsData = await api(
    `/api/dashboard/widget/${recentRecordsWidget.body.widgetKey}?rowLimit=1&visibleFields=buyer`,
  );
  assert.equal(recentRecordsData.response.status, 200);
  assert.equal(recentRecordsData.body.records.length, 1);
  assert.deepEqual(Object.keys(recentRecordsData.body.records[0]), ["buyer"]);
  const switchedRecentRecords = await api(
    `/api/dashboard/widget/${recentRecordsWidget.body.widgetKey}?recordMetricKey=records.refueling&rowLimit=1&visibleFields=aircraft`,
  );
  assert.equal(switchedRecentRecords.response.status, 200);
  assert.equal(switchedRecentRecords.body.metricKey, "records.refueling");
  assert.deepEqual(switchedRecentRecords.body.columns, [{ key: "aircraft", label: "Борт" }]);
  const periodRecentRecords = await api(
    `/api/dashboard/widget/${recentRecordsWidget.body.widgetKey}?rowLimit=50&visibleFields=date&range=custom&from=2026-01-01&to=2026-01-31`,
  );
  assert.equal(periodRecentRecords.response.status, 200);
  assert.ok(
    periodRecentRecords.body.records.every((record) => record.date >= "2026-01-01" && record.date <= "2026-01-31"),
    "custom record widgets must filter rows by the dashboard period",
  );
  const warehouseRecordsWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Последние операции склада",
      metricKey: "records.warehouse",
      visualization: "table",
      defaultConfig: { rowLimit: 50, visibleFields: ["warehouse", "quantity"] },
    }),
  });
  assert.equal(warehouseRecordsWidget.response.status, 201);
  const warehouseRecordsData = await api(
    `/api/dashboard/widget/${warehouseRecordsWidget.body.widgetKey}?rowLimit=50&visibleFields=warehouse,quantity`,
  );
  assert.equal(warehouseRecordsData.response.status, 200);
  assert.ok(
    warehouseRecordsData.body.records.some((record) => record.warehouse === allowedLikWarehouse.name),
    "warehouse table should include the permitted LIK warehouse",
  );
  assert.equal(
    warehouseRecordsData.body.records.some((record) => record.warehouse === restrictedLikWarehouse.name),
    false,
    "warehouse table must exclude restricted LIK warehouses when fields and row limit are explicit",
  );

  const createdCustomWidget = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Количество сделок по дням",
      metricKey: "opt.operation_count",
      visualization: "line",
      defaultConfig: customConfig,
    }),
  });
  assert.equal(createdCustomWidget.response.status, 201);
  const customWidgetKey = createdCustomWidget.body.widgetKey;
  assert.match(customWidgetKey, /^custom-opt-/);

  const customData = await api(
    `/api/dashboard/widget/${customWidgetKey}?range=custom&from=2026-01-01&to=2026-01-31&groupBy=day`,
  );
  assert.equal(customData.response.status, 200);
  assert.equal(customData.body.value, 2);
  const otherRegistration = await fetch(new URL("/api/auth/register", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: `dashboard-other-${randomUUID()}@example.test`,
      password,
      firstName: "Other",
      lastName: "User",
    }),
  });
  assert.equal(otherRegistration.status, 201);
  const otherCookie = otherRegistration.headers.get("set-cookie")?.split(";", 1)[0];
  assert.ok(otherCookie);
  const otherUser = await otherRegistration.json();
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [sharedDashboardRole.rows[0].id, otherUser.id]);
  const foreignCustomData = await fetch(new URL(`/api/dashboard/widget/${customWidgetKey}`, baseUrl), {
    headers: { Cookie: otherCookie },
  });
  assert.equal(foreignCustomData.status, 404, "custom widget data must be private to its owner");

  const customAvailable = await api("/api/dashboard/widgets/available");
  assert.ok(customAvailable.body.some((item) => item.widgetKey === customWidgetKey && item.isCustom));

  const customInstance = {
    id: "custom-widget-instance",
    widgetKey: customWidgetKey,
    x: 6,
    y: 0,
    w: 6,
    h: 3,
    config: customConfig,
  };
  const customLayout = [
    { i: widget.id, x: 0, y: 0, w: 6, h: 3 },
    { i: customInstance.id, x: 6, y: 0, w: 6, h: 3 },
  ];
  const customSave = await api("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({ layout: customLayout, widgets: [widget, customInstance] }),
  });
  assert.equal(customSave.response.status, 200);
  assert.ok(customSave.body.widgets.some((item) => item.widgetKey === customWidgetKey));

  const customTemplate = await api("/api/dashboard/templates", {
    method: "POST",
    body: JSON.stringify({
      name: "Шаблон с личным виджетом",
      layout: customLayout,
      widgets: [widget, customInstance],
    }),
  });
  assert.equal(customTemplate.response.status, 200);
  assert.ok(customTemplate.body.widgets.some((item) => item.widgetKey === customWidgetKey));
  const roleTemplateCreated = await api("/api/dashboard/templates", {
    method: "POST",
    body: JSON.stringify({
      name: "Шаблон для роли при создании",
      roleId: sharedDashboardRole.rows[0].id,
      layout: [{ i: widget.id, x: 0, y: 0, w: 6, h: 3 }],
      widgets: [widget],
    }),
  });
  assert.equal(roleTemplateCreated.response.status, 200);
  assert.equal(roleTemplateCreated.body.roleId, sharedDashboardRole.rows[0].id);

  const customWidgetLibrary = await api("/api/dashboard/widgets/custom");
  assert.equal(customWidgetLibrary.response.status, 200);
  const listedCustomWidget = customWidgetLibrary.body.find((item) => item.id === createdCustomWidget.body.id);
  assert.ok(listedCustomWidget);
  assert.deepEqual(
    listedCustomWidget.usage.map((item) => item.name).sort(),
    ["Личный дашборд", "Шаблон с личным виджетом"].sort(),
  );

  const updatedCustomWidget = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      name: "Количество сделок по неделям",
      description: "Обновлённое описание",
      metricKey: "refueling.operation_count",
      visualization: "bar",
      defaultConfig: { range: "month", groupBy: "week" },
    }),
  });
  assert.equal(updatedCustomWidget.response.status, 200);
  assert.equal(updatedCustomWidget.body.widgetKey, customWidgetKey, "editing the metric must not change the widget's stable identity");

  const configurationAfterEdit = await api("/api/dashboard/configuration");
  const editedDashboardWidget = configurationAfterEdit.body.widgets.find((item) => item.id === customInstance.id);
  assert.equal(editedDashboardWidget.widgetKey, updatedCustomWidget.body.widgetKey);
  assert.deepEqual(
    { x: editedDashboardWidget.x, y: editedDashboardWidget.y, w: editedDashboardWidget.w, h: editedDashboardWidget.h },
    { x: customInstance.x, y: customInstance.y, w: customInstance.w, h: customInstance.h },
  );
  assert.deepEqual(editedDashboardWidget.config, customConfig, "editing a widget must preserve the owner's personal filters");
  const dashboardLayoutAfterEdit = await pool.query(
    "SELECT layout FROM dashboard_configurations WHERE user_id = $1",
    [registeredUser.id],
  );
  assert.deepEqual(dashboardLayoutAfterEdit.rows[0].layout, customLayout);

  const templateAfterEdit = await api(`/api/dashboard/templates/${customTemplate.body.id}`);
  assert.equal(templateAfterEdit.response.status, 200);
  const editedTemplateWidget = templateAfterEdit.body.widgets.find((item) => item.id === customInstance.id);
  assert.equal(editedTemplateWidget.widgetKey, updatedCustomWidget.body.widgetKey);
  assert.deepEqual(
    { x: editedTemplateWidget.x, y: editedTemplateWidget.y, w: editedTemplateWidget.w, h: editedTemplateWidget.h },
    { x: customInstance.x, y: customInstance.y, w: customInstance.w, h: customInstance.h },
  );
  assert.deepEqual(editedTemplateWidget.config, customConfig, "editing a widget must preserve saved template filters");

  const shareRoles = await api("/api/dashboard/sharing/roles");
  assert.equal(shareRoles.response.status, 200);
  assert.ok(shareRoles.body.some((role) => role.id === sharedDashboardRole.rows[0].id));

  const foreignShareAttempt = await fetch(
    new URL(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}/sharing`, baseUrl),
    {
      method: "PATCH",
      headers: { Cookie: otherCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ roleId: sharedDashboardRole.rows[0].id }),
    },
  );
  assert.equal(foreignShareAttempt.status, 404, "only the widget owner may publish it");

  const publishedWidget = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}/sharing`, {
    method: "PATCH",
    body: JSON.stringify({ roleId: sharedDashboardRole.rows[0].id }),
  });
  assert.equal(publishedWidget.response.status, 200);
  assert.equal(publishedWidget.body.sharedRoleId, sharedDashboardRole.rows[0].id);

  const otherApi = async (path, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set("Cookie", otherCookie);
    if (init.body) headers.set("Content-Type", "application/json");
    const response = await fetch(new URL(path, baseUrl), { ...init, headers });
    const body = await response.json().catch(() => null);
    return { response, body };
  };
  const sharedAvailable = await otherApi("/api/dashboard/widgets/available");
  assert.ok(sharedAvailable.body.some((item) => item.widgetKey === customWidgetKey && item.isCustom));
  assert.equal(sharedAvailable.body.some((item) => item.widgetKey === "opt_summary"), false);
  const deniedSharedMetric = await otherApi("/api/dashboard/widget/opt_summary?range=month");
  assert.equal(deniedSharedMetric.response.status, 403,
    "the recipient's own permissions still gate built-in widget data");
  const sharedData = await otherApi(`/api/dashboard/widget/${customWidgetKey}?range=month`);
  assert.equal(sharedData.response.status, 200, "shared widget data should be evaluated for the viewer");
  const deletePublishedWidget = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}`, {
    method: "DELETE",
  });
  assert.equal(deletePublishedWidget.response.status, 409);
  assert.match(deletePublishedWidget.body.message, /Публикация для команды/);

  const publishedTemplate = await api(`/api/dashboard/templates/${customTemplate.body.id}`, {
    method: "PATCH",
    body: JSON.stringify({ roleId: sharedDashboardRole.rows[0].id }),
  });
  assert.equal(publishedTemplate.response.status, 200);
  assert.equal(publishedTemplate.body.roleId, sharedDashboardRole.rows[0].id);
  const otherTemplates = await otherApi("/api/dashboard/templates");
  assert.ok(otherTemplates.body.some((item) => item.id === customTemplate.body.id));
  const roleTemplateForRecipient = otherTemplates.body.find((item) => item.id === roleTemplateCreated.body.id);
  assert.ok(roleTemplateForRecipient);
  assert.equal(roleTemplateForRecipient.widgets.length, 0,
    "a shared template must omit metrics the recipient cannot access");
  const sharedTemplate = await otherApi(`/api/dashboard/templates/${customTemplate.body.id}`);
  assert.equal(sharedTemplate.response.status, 200);
  assert.equal(sharedTemplate.body.widgets.some((item) => item.widgetKey === "opt_summary"), false);
  assert.ok(sharedTemplate.body.widgets.some((item) => item.widgetKey === customWidgetKey));
  const appliedSharedTemplate = await otherApi(`/api/dashboard/templates/${customTemplate.body.id}/apply`, { method: "POST" });
  assert.equal(appliedSharedTemplate.response.status, 200);
  assert.ok(appliedSharedTemplate.body.widgets.some((item) => item.widgetKey === customWidgetKey));
  const sharedUserDashboardBeforeRevoke = await pool.query(
    "SELECT layout, widgets FROM dashboard_configurations WHERE user_id = $1",
    [otherUser.id],
  );
  assert.equal(sharedUserDashboardBeforeRevoke.rows.length, 1);

  const revokedWidget = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}/sharing`, {
    method: "PATCH",
    body: JSON.stringify({ roleId: null }),
  });
  assert.equal(revokedWidget.response.status, 200);
  const deniedAfterRevoke = await otherApi(`/api/dashboard/widget/${customWidgetKey}`);
  assert.equal(deniedAfterRevoke.response.status, 404);
  const dashboardAfterRevoke = await otherApi("/api/dashboard/configuration");
  assert.equal(dashboardAfterRevoke.body.widgets.some((item) => item.widgetKey === customWidgetKey), false);
  const storedDashboardAfterRevoke = await pool.query(
    "SELECT layout, widgets FROM dashboard_configurations WHERE user_id = $1",
    [otherUser.id],
  );
  assert.deepEqual(storedDashboardAfterRevoke.rows, sharedUserDashboardBeforeRevoke.rows,
    "revoking access must not rewrite the recipient's stored dashboard");

  const republishedWidget = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}/sharing`, {
    method: "PATCH",
    body: JSON.stringify({ roleId: sharedDashboardRole.rows[0].id }),
  });
  assert.equal(republishedWidget.response.status, 200);
  const restoredDashboard = await otherApi("/api/dashboard/configuration");
  assert.ok(restoredDashboard.body.widgets.some((item) => item.widgetKey === customWidgetKey),
    "republishing should restore the still-saved dashboard widget");

  const revokedTemplate = await api(`/api/dashboard/templates/${customTemplate.body.id}`, {
    method: "PATCH",
    body: JSON.stringify({ roleId: null }),
  });
  assert.equal(revokedTemplate.response.status, 200);
  const hiddenTemplate = await otherApi(`/api/dashboard/templates/${customTemplate.body.id}`);
  assert.equal(hiddenTemplate.response.status, 404);
  const removedRoleTemplate = await api(`/api/dashboard/templates/${roleTemplateCreated.body.id}`, { method: "DELETE" });
  assert.equal(removedRoleTemplate.response.status, 200);
  const revokedWidgetAgain = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}/sharing`, {
    method: "PATCH",
    body: JSON.stringify({ roleId: null }),
  });
  assert.equal(revokedWidgetAgain.response.status, 200);
  const clearSharedDashboard = await otherApi("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({ layout: [], widgets: [] }),
  });
  assert.equal(clearSharedDashboard.response.status, 200);

  const customDeleteInUse = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}`, {
    method: "DELETE",
  });
  assert.equal(customDeleteInUse.response.status, 409);
  assert.match(customDeleteInUse.body.message, /Личный дашборд/);
  assert.match(customDeleteInUse.body.message, /Шаблон с личным виджетом/);

  const unsupportedMetric = await api("/api/dashboard/widgets/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Недоступный показатель",
      metricKey: "opt.private_table",
      visualization: "table",
      defaultConfig: { range: "month" },
    }),
  });
  assert.equal(unsupportedMetric.response.status, 400);

  const restrictedRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-restricted-${randomUUID()}`, ["refueling.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [restrictedRole.rows[0].id, registeredUser.id]);
  const deniedRecentRecordsData = await api(`/api/dashboard/widget/${recentRecordsWidget.body.widgetKey}`);
  assert.equal(deniedRecentRecordsData.response.status, 403,
    "recent-record data must disappear when the viewer loses source permission");
  const deniedOtherRecentRecordsData = await api(
    `/api/dashboard/widget/${recentRecordsWidget.body.widgetKey}?recordMetricKey=records.exchange`,
  );
  assert.equal(deniedOtherRecentRecordsData.response.status, 403,
    "live source switching must enforce permission for the selected record type");
  const deniedExchangeDealsBuilderData = await api(
    `/api/dashboard/widget/${exchangeDealsBuilderWidget.body.widgetKey}`,
  );
  assert.equal(deniedExchangeDealsBuilderData.response.status, 403,
    "custom builder data must be denied when the viewer loses source permission");
  const deletedRecentRecordsWidget = await api(`/api/dashboard/widgets/custom/${recentRecordsWidget.body.id}`, {
    method: "DELETE",
  });
  assert.equal(deletedRecentRecordsWidget.response.status, 200);

  const restrictedWidgets = await api("/api/dashboard/widgets/available");
  assert.equal(restrictedWidgets.response.status, 200);
  assert.equal(restrictedWidgets.body.some((item) => item.widgetKey === "opt_summary"), false);
  assert.ok(restrictedWidgets.body.every((item) => item.isCustom));
  const directOptAccess = await api("/api/dashboard/widget/opt_summary?range=month");
  assert.equal(directOptAccess.response.status, 403);
  const privateOptions = await api("/api/dashboard/widget/opt_summary/filters");
  assert.equal(privateOptions.response.status, 403);
  const filteredConfiguration = await api("/api/dashboard/configuration");
  assert.equal(filteredConfiguration.body.widgets.some((item) => item.widgetKey === "opt_summary"), false);
  assert.equal(filteredConfiguration.body.widgets.some((item) => item.widgetKey === updatedCustomWidget.body.widgetKey), true);
  const allowedCustomData = await api(`/api/dashboard/widget/${updatedCustomWidget.body.widgetKey}?range=month`);
  assert.equal(allowedCustomData.response.status, 200);

  const deniedWrite = await api("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({ layout, widgets: [widget] }),
  });
  assert.equal(deniedWrite.response.status, 403);

  const restrictedReset = await api("/api/dashboard/reset", { method: "POST" });
  assert.equal(restrictedReset.response.status, 200);
  assert.equal(restrictedReset.body.widgets.length, 2);
  assert.ok(
    restrictedReset.body.widgets.every((item) => item.widgetKey.startsWith("custom-refueling-")),
    "a refueling-only role should receive only refueling quick-start widgets",
  );

  const removedCustomTemplate = await api(`/api/dashboard/templates/${customTemplate.body.id}`, { method: "DELETE" });
  assert.equal(removedCustomTemplate.response.status, 200);
  const deletedUnusedWidget = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}`, { method: "DELETE" });
  assert.equal(deletedUnusedWidget.response.status, 200);

  const selectedRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-template-selected-${randomUUID()}`, ["opt.view", "refueling.view"]],
  );
  const otherRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-template-other-${randomUUID()}`, ["opt.view", "refueling.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [selectedRole.rows[0].id, registeredUser.id]);
  await pool.query("DELETE FROM dashboard_configurations WHERE user_id = $1", [registeredUser.id]);

  const selectedRoleLayout = [{ i: "role-opt-summary", x: 0, y: 0, w: 6, h: 3 }];
  const selectedRoleWidgets = [{
    id: "role-opt-summary",
    widgetKey: "opt_summary",
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    config: { range: "month" },
  }];
  const otherRoleLayout = [{ i: "role-refueling-summary", x: 0, y: 0, w: 6, h: 3 }];
  const otherRoleWidgets = [{
    id: "role-refueling-summary",
    widgetKey: "refueling_summary",
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    config: { range: "month" },
  }];
  await pool.query(
    `INSERT INTO dashboard_templates
       (name, category, role_id, config_version, layout, widgets, is_system, is_active)
     VALUES
       ('Ролевой дашборд по умолчанию', 'role', $1, 2, $2::jsonb, $3::jsonb, true, true),
       ('Ролевой дашборд по умолчанию', 'role', $4, 2, $5::jsonb, $6::jsonb, true, true)`,
    [
      selectedRole.rows[0].id,
      JSON.stringify(selectedRoleLayout),
      JSON.stringify(selectedRoleWidgets),
      otherRole.rows[0].id,
      JSON.stringify(otherRoleLayout),
      JSON.stringify(otherRoleWidgets),
    ],
  );

  const roleDefaultCards = await api("/api/dashboard/templates?category=role");
  const roleDefaultRows = roleDefaultCards.body.filter((template) => template.isVirtual);
  assert.equal(roleDefaultRows.length, 1, "the current user should see one generated template for their role");
  assert.equal(roleDefaultRows[0].roleId, selectedRole.rows[0].id);
  assert.ok(
    roleDefaultRows[0].widgets.every((item) => item.metricKey && item.visualization),
    "role templates should use the new metric and visualization contract",
  );

  const selectedRoleConfiguration = await api("/api/dashboard/configuration");
  assert.equal(selectedRoleConfiguration.response.status, 200);
  assert.ok(selectedRoleConfiguration.body.widgets.length > 0);
  assert.ok(selectedRoleConfiguration.body.widgets.every((item) => item.widgetKey.startsWith("custom-")));

  const modernSystemTemplates = await api("/api/dashboard/templates?category=system");
  assert.equal(modernSystemTemplates.response.status, 200);
  assert.ok(modernSystemTemplates.body.length > 0);
  assert.ok(modernSystemTemplates.body.every((template) => template.isVirtual));
  assert.ok(modernSystemTemplates.body.every((template) =>
    template.widgets.every((item) => item.metricKey && item.visualization),
  ));
  const appliedModernTemplate = await api("/api/dashboard/templates/system:operations/apply", { method: "POST" });
  assert.equal(appliedModernTemplate.response.status, 200);
  assert.ok(appliedModernTemplate.body.widgets.length > 0);
  assert.ok(appliedModernTemplate.body.widgets.every((item) => item.widgetKey.startsWith("custom-")));
});
