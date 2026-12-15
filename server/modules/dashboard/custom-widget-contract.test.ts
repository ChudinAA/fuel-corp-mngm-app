import assert from "node:assert/strict";
import test from "node:test";
import {
  customWidgetConfigSchema,
  customWidgetDefinitionInputSchema,
  customWidgetSupportsBreakdown,
  getCustomWidgetMetric,
} from "./custom-widget-contract";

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
