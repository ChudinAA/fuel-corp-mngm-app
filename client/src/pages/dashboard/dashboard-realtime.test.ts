import assert from "node:assert/strict";
import test from "node:test";
import {
  dashboardCustomWidgetRefreshInterval,
  dashboardWidgetFilterQueryKeysForEntity,
  dashboardWidgetQueryKeysForEntity,
} from "./dashboard-realtime";
import { dashboardWidgetQueryPrefix, dashboardWidgetRefreshInterval } from "./dashboard-widget-query";

test("live dashboard widgets use event-backed refresh and unlisted widgets get a 30-second fallback", () => {
  assert.equal(dashboardWidgetRefreshInterval("opt_summary"), false);
  assert.equal(dashboardWidgetRefreshInterval("warehouse_balances"), false);
  assert.equal(dashboardWidgetRefreshInterval("warehouse_alerts"), 30_000);
  assert.equal(dashboardWidgetRefreshInterval("future_widget"), 30_000);
  assert.equal(dashboardWidgetQueryPrefix("recent_operations"), "/api/dashboard/widget/recent_operations");
});

test("dashboard widget data is invalidated for every relevant entity event", () => {
  assert.deepEqual(dashboardWidgetQueryKeysForEntity("opt"), [
    ["/api/dashboard/widget/opt_stats"],
    ["/api/dashboard/widget/profit_month"],
    ["/api/dashboard/widget/recent_operations"],
    ["/api/dashboard/widget/week_stats"],
    ["/api/dashboard/widget/opt_summary"],
    ["/api/dashboard/custom-widget-data", "opt"],
    ["/api/dashboard/custom-widget-data", "warehouse"],
  ]);
  assert.deepEqual(dashboardWidgetQueryKeysForEntity("warehouses-crud"), [
    ["/api/dashboard/widget/warehouse_balances"],
    ["/api/dashboard/widget/warehouse_alerts"],
    ["/api/dashboard/custom-widget-data", "warehouse"],
  ]);
  assert.deepEqual(dashboardWidgetQueryKeysForEntity("customers"), [
    ["/api/dashboard/widget/recent_operations"],
  ]);
  assert.deepEqual(dashboardWidgetQueryKeysForEntity("unrelated"), []);
  assert.deepEqual(dashboardWidgetQueryKeysForEntity("plan-entries"), [
    ["/api/dashboard/custom-widget-data", "planning"],
  ]);
  assert.deepEqual(dashboardWidgetQueryKeysForEntity("logistics-plan"), [
    ["/api/dashboard/custom-widget-data", "logistics"],
  ]);
  assert.deepEqual(dashboardWidgetQueryKeysForEntity("exchange-advances"), [
    ["/api/dashboard/custom-widget-data", "exchange"],
  ]);
  assert.deepEqual(dashboardWidgetQueryKeysForEntity("refueling"), [
    ["/api/dashboard/widget/refueling_stats"],
    ["/api/dashboard/widget/profit_month"],
    ["/api/dashboard/widget/recent_operations"],
    ["/api/dashboard/widget/week_stats"],
    ["/api/dashboard/widget/refueling_summary"],
    ["/api/dashboard/custom-widget-data", "refueling"],
    ["/api/dashboard/custom-widget-data", "warehouse"],
  ]);
  assert.deepEqual(dashboardWidgetFilterQueryKeysForEntity("bases"), [
    ["/api/dashboard/widget/opt_summary/filters"],
    ["/api/dashboard/widget/refueling_summary/filters"],
  ]);
});

test("custom records widgets keep a 10-second polling fallback", () => {
  assert.equal(dashboardCustomWidgetRefreshInterval("records.logistics"), 10_000);
  assert.equal(dashboardCustomWidgetRefreshInterval(undefined), 30_000);
  assert.equal(dashboardCustomWidgetRefreshInterval("planning.expense_execution_by_basis"), 30_000);
});
