import assert from "node:assert/strict";
import test from "node:test";
import {
  customWidgetConfigSchema,
  customWidgetDefinitionInputSchema,
  customWidgetSupportsBreakdown,
  customWidgetSupportsConfig,
  getCustomWidgetMetric,
  getCustomWidgetRecordSource,
} from "./custom-widget-contract";
import { hasWidgetPermissions } from "./dashboard-contract";

test("custom widget contract accepts pie charts and safe breakdowns", () => {
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "Выручка по аэропортам",
    metricKey: "refueling.revenue",
    visualization: "pie",
    defaultConfig: { range: "month", breakdownBy: "basis" },
  }).success, true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("refueling.revenue")!, "basis"), true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("warehouse.stock_tonnes")!, "warehouse"), true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("warehouse.stock_tonnes")!, "basis"), false);
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "Маржа по контрагентам",
    metricKey: "opt.margin_percent",
    visualization: "pie",
    defaultConfig: { range: "month", breakdownBy: "counterparty" },
  }).success, true);
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "Показать остаток аванса",
    metricKey: "exchange.advance_balance",
    visualization: "kpi",
    defaultConfig: { breakdownBy: "seller" },
  }).success, true);
});

test("custom widget comparison periods require a valid bounded range", () => {
  assert.equal(customWidgetConfigSchema.safeParse({
    range: "custom",
    from: "2026-12-01",
    to: "2026-12-31",
    compareFrom: "2026-11-01",
    compareTo: "2026-11-30",
  }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    range: "custom",
    from: "2026-12-01",
    to: "2026-12-31",
    compareFrom: "2026-12-31",
  }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({
    range: "custom",
    from: "2026-12-01",
    to: "2026-12-31",
    compareFrom: "2025-01-01",
    compareTo: "2026-02-01",
  }).success, false);
});

test("planning execution accepts up to eight unique airport filters", () => {
  const ids = Array.from({ length: 8 }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);
  assert.equal(customWidgetConfigSchema.safeParse({ range: "month", basisIds: ids }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({ range: "month", basisIds: [...ids, "10000000-0000-4000-8000-000000000001"] }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({ range: "month", basisIds: [ids[0], ids[0]] }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({ range: "month", basisIds: ids.join(",") }).success, true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("planning.expense_execution_by_basis")!, "basis"), true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("planning.expense_execution_by_basis")!, "warehouse"), false);
  assert.equal(hasWidgetPermissions(
    [...getCustomWidgetMetric("planning.expense_execution_by_basis")!.requiredPermissions],
    ["planning.view", "warehouses.view"],
  ), true);
  assert.equal(hasWidgetPermissions(
    [...getCustomWidgetMetric("planning.expense_execution_by_basis")!.requiredPermissions],
    ["planning-logistics.view", "warehouses.view"],
  ), false);
});

test("monthly warehouse economics keeps the viewing period out of the saved widget config", () => {
  const metric = getCustomWidgetMetric("warehouse.monthly_stock_economics");
  assert.equal(metric?.periodType, "monthly_snapshot");
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "История склада",
    metricKey: "warehouse.monthly_stock_economics",
    visualization: "line",
    defaultConfig: {
      warehouseIds: ["00000000-0000-4000-8000-000000000001"],
      productTypes: ["kerosene", "pvkj"],
    },
  }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    historyFrom: "2022-01-01",
    historyTo: "2026-12-31",
    productTypes: ["kerosene", "kerosene"],
  }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({
    historyFrom: "2022-01-01",
    historyTo: "2026-12-31",
    warehouseIds: ["00000000-0000-4000-8000-000000000001"],
    productTypes: ["kerosene", "pvkj"],
    stockSeriesMode: "warehouse_product",
  }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    stockSeriesMode: "by-warehouse",
  }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({
    historyFrom: "2010-01-01",
    historyTo: "2026-12-31",
  }).success, false);
});

test("recent-record widgets expose only curated fields and bounded row counts", () => {
  const metric = getCustomWidgetMetric("records.opt")!;
  const validConfig = { rowLimit: 20, visibleFields: ["date", "buyer"] };
  assert.equal(customWidgetSupportsConfig(metric, "table", validConfig), true);
  assert.equal(customWidgetSupportsConfig(metric, "line", validConfig), false);
  assert.equal(customWidgetSupportsConfig(metric, "table", { ...validConfig, visibleFields: ["password"] }), false);
  assert.equal(customWidgetConfigSchema.safeParse({ rowLimit: 51, visibleFields: ["date"] }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({ rowLimit: "10", visibleFields: "date,buyer" }).success, true);

  const sourceKeys = [
    "records.opt",
    "records.refueling",
    "records.warehouse",
    "records.planning",
    "records.exchange",
    "records.abroad",
    "records.logistics",
    "records.movement",
    "records.exchange_deals",
    "records.exchange_railway",
    "records.abroad_advances",
    "records.budget",
    "records.prices",
    "records.delivery",
    "records.lik_refueling",
    "records.lik_movement",
    "records.equipment",
  ];
  assert.deepEqual(sourceKeys.map((key) => getCustomWidgetRecordSource(key)?.key), sourceKeys);
  for (const [key, permission] of [
    ["records.movement", "movement.view"],
    ["records.exchange_deals", "exchange-deals.view"],
    ["records.exchange_railway", "exchange-deals.view"],
    ["records.abroad_advances", "abroad.view"],
    ["records.budget", "budget.view"],
    ["records.prices", "prices.view"],
    ["records.delivery", "delivery.view"],
    ["records.lik_refueling", "lik-refueling.view"],
    ["records.lik_movement", "lik-movement.view"],
    ["records.equipment", "equipment.view"],
  ]) {
    const source = getCustomWidgetRecordSource(key)!;
    assert.ok(source.fields.length > 0, `${key} must expose curated fields`);
    assert.ok(source.requiredPermissions.includes(permission), `${key} must require ${permission}`);
    assert.equal(hasWidgetPermissions([...source.requiredPermissions], []), false,
      `${key} must not be available without its permissions`);
    assert.equal(hasWidgetPermissions([...source.requiredPermissions], [...source.requiredPermissions]), true);
  }
  assert.equal(getCustomWidgetMetric("counterparties.margin_percent")?.requiredPermissions.includes("opt.view"), true);
  assert.equal(getCustomWidgetMetric("counterparties.margin_percent")?.requiredPermissions.includes("refueling.view"), true);
  assert.equal(getCustomWidgetMetric("counterparties.margin_percent")?.requiredPermissions.includes("counterparties.view"), true);
  assert.equal(getCustomWidgetMetric("records.finance"), undefined);
  assert.equal(getCustomWidgetMetric("records.reports"), undefined);
});
