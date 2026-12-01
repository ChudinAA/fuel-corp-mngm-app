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
    [`dashboard-custom-metrics-${randomUUID()}`, ["opt.view", "refueling.view", "warehouses.view", "transportation.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [customMetricRole.rows[0].id, registeredUser.id]);

  const testSuffix = randomUUID();
  await pool.query(
    `INSERT INTO widget_definitions
       (widget_key, name, category, required_permissions, is_active)
     VALUES ('test_w_0', 'Unsupported test widget', 'test', '[]'::jsonb, true)
     ON CONFLICT (widget_key) DO UPDATE SET is_active = true`,
  );
  const bases = await pool.query(
    "INSERT INTO bases (name, base_type) VALUES ($1, 'wholesale'), ($2, 'wholesale') RETURNING id, name",
    [`dashboard-base-a-${testSuffix}`, `dashboard-base-b-${testSuffix}`],
  );
  const supplier = await pool.query(
    "INSERT INTO suppliers (name) VALUES ($1) RETURNING id",
    [`dashboard-supplier-${testSuffix}`],
  );
  const buyer = await pool.query(
    "INSERT INTO customers (name, module) VALUES ($1, 'wholesale') RETURNING id",
    [`dashboard-buyer-${testSuffix}`],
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
  await pool.query(
    `INSERT INTO warehouses
       (name, current_balance_tonnes, pvkj_balance_tonnes, equipment_type, is_active)
     VALUES ($1, 12.5, 1.25, 'common', true),
            ($2, 100, 0, 'common', false)`,
    [`dashboard-warehouse-active-${testSuffix}`, `dashboard-warehouse-inactive-${testSuffix}`],
  );
  await pool.query(
    `INSERT INTO transportation (buyer_id, deal_date, quantity_tonnes, is_draft)
     VALUES ($1, '2026-01-18', 8.5, false),
            ($1, '2026-01-25', 100, true),
            ($1, '2025-12-18', 4, false)`,
    [buyer.rows[0].id],
  );

  const available = await api("/api/dashboard/widgets/available");
  assert.equal(available.response.status, 200);
  assert.ok(available.body.some((widget) => widget.widgetKey === "opt_summary"));
  assert.ok(available.body.some((widget) => widget.widgetKey === "refueling_summary"));
  assert.equal(available.body.some((widget) => widget.widgetKey === "test_w_0"), false);

  const initial = await api("/api/dashboard/configuration");
  assert.equal(initial.response.status, 200);
  assert.equal(initial.body.isDefault, true);
  assert.ok(initial.body.widgets.some((item) => item.widgetKey === "opt_summary"));
  assert.ok(initial.body.widgets.some((item) => item.widgetKey === "refueling_summary"));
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
  assert.ok(reset.body.widgets.some((item) => item.widgetKey === "opt_summary"));
  assert.ok(reset.body.widgets.some((item) => item.widgetKey === "refueling_summary"));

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

  const warehousePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "warehouse.stock_tonnes",
      visualization: "kpi",
      config: { range: "custom", from: "2020-01-01", to: "2020-01-02" },
    }),
  });
  assert.equal(warehousePreview.response.status, 200);
  assert.equal(warehousePreview.body.value, 13.75, "warehouse snapshot should sum only active warehouse balances");
  assert.equal(warehousePreview.body.startDate, warehousePreview.body.endDate, "warehouse balances are reported as a current snapshot");

  const logisticsCountPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.delivery_count",
      visualization: "line",
      config: customConfig,
    }),
  });
  assert.equal(logisticsCountPreview.response.status, 200);
  assert.equal(logisticsCountPreview.body.value, 1, "only completed transportation records in the period should be counted");

  const logisticsVolumePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({
      metricKey: "logistics.delivery_volume_tonnes",
      visualization: "bar",
      config: customConfig,
    }),
  });
  assert.equal(logisticsVolumePreview.response.status, 200);
  assert.equal(logisticsVolumePreview.body.value, 8.5, "transportation volume should use its own module and selected period");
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
  assert.equal(logisticsWidgetData.body.value, 1);

  const warehouseOnlyRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-warehouse-only-${randomUUID()}`, ["warehouses.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [warehouseOnlyRole.rows[0].id, registeredUser.id]);
  const warehouseOnlyCatalog = await api("/api/dashboard/widgets/custom/catalog");
  assert.ok(warehouseOnlyCatalog.body.some((item) => item.key === "warehouse.stock_tonnes"));
  assert.equal(warehouseOnlyCatalog.body.some((item) => item.key.startsWith("logistics.")), false);
  const warehouseOnlyAvailable = await api("/api/dashboard/widgets/available");
  assert.equal(warehouseOnlyAvailable.body.some((item) => item.widgetKey === createdLogisticsWidget.body.widgetKey), false);
  const deniedLogisticsWidgetData = await api(`/api/dashboard/widget/${createdLogisticsWidget.body.widgetKey}`);
  assert.equal(deniedLogisticsWidgetData.response.status, 403);
  const deniedLogisticsPreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "logistics.delivery_count", visualization: "kpi", config: customConfig }),
  });
  assert.equal(deniedLogisticsPreview.response.status, 403);

  const transportationOnlyRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-transportation-only-${randomUUID()}`, ["transportation.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [transportationOnlyRole.rows[0].id, registeredUser.id]);
  const transportationOnlyCatalog = await api("/api/dashboard/widgets/custom/catalog");
  assert.equal(transportationOnlyCatalog.body.some((item) => item.key === "warehouse.stock_tonnes"), false);
  assert.ok(transportationOnlyCatalog.body.some((item) => item.key === "logistics.delivery_count"));
  const transportationOnlyAvailable = await api("/api/dashboard/widgets/available");
  assert.ok(transportationOnlyAvailable.body.some((item) => item.widgetKey === createdLogisticsWidget.body.widgetKey));
  const deniedWarehousePreview = await api("/api/dashboard/widgets/custom/preview", {
    method: "POST",
    body: JSON.stringify({ metricKey: "warehouse.stock_tonnes", visualization: "kpi", config: {} }),
  });
  assert.equal(deniedWarehousePreview.response.status, 403);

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
  assert.match(updatedCustomWidget.body.widgetKey, /^custom-refueling-/);

  const configurationAfterEdit = await api("/api/dashboard/configuration");
  const editedDashboardWidget = configurationAfterEdit.body.widgets.find((item) => item.id === customInstance.id);
  assert.equal(editedDashboardWidget.widgetKey, updatedCustomWidget.body.widgetKey);
  assert.deepEqual(
    { x: editedDashboardWidget.x, y: editedDashboardWidget.y, w: editedDashboardWidget.w, h: editedDashboardWidget.h },
    { x: customInstance.x, y: customInstance.y, w: customInstance.w, h: customInstance.h },
  );
  assert.deepEqual(editedDashboardWidget.config, { range: "month", groupBy: "week" });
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
  assert.deepEqual(editedTemplateWidget.config, { range: "month", groupBy: "week" });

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

  const restrictedWidgets = await api("/api/dashboard/widgets/available");
  assert.equal(restrictedWidgets.response.status, 200);
  assert.equal(restrictedWidgets.body.some((item) => item.widgetKey === "opt_summary"), false);
  assert.equal(restrictedWidgets.body.some((item) => item.widgetKey === "refueling_summary"), true);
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
  assert.deepEqual(restrictedReset.body.widgets.map((item) => item.widgetKey), ["refueling_summary"]);

  const removedCustomTemplate = await api(`/api/dashboard/templates/${customTemplate.body.id}`, { method: "DELETE" });
  assert.equal(removedCustomTemplate.response.status, 200);
  const deletedUnusedWidget = await api(`/api/dashboard/widgets/custom/${createdCustomWidget.body.id}`, { method: "DELETE" });
  assert.equal(deletedUnusedWidget.response.status, 200);
});
