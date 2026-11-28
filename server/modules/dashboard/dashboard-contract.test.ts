import assert from "node:assert/strict";
import test from "node:test";
import {
  dashboardConfigurationInputSchema,
  filterDashboardConfiguration,
  hasWidgetPermissions,
  widgetRequiredPermissions,
} from "./dashboard-contract";

test("a mixed-data dashboard widget requires every source permission", () => {
  const required = widgetRequiredPermissions("recent_operations", ["opt.view"]);
  assert.deepEqual(required, ["opt.view", "refueling.view", "movement.view"]);
  assert.equal(hasWidgetPermissions(required, ["opt.view", "movement.view"]), false);
  assert.equal(hasWidgetPermissions(required, ["opt.view", "refueling.view", "movement.view"]), true);
  assert.equal(hasWidgetPermissions([], [], false), false);
  assert.equal(hasWidgetPermissions([], [], true), true);
});

test("dashboard configuration rejects malformed grid and unmatched widget records", () => {
  const valid = {
    layout: [{ i: "opt-1", x: 0, y: 0, w: 4, h: 2 }],
    widgets: [{ id: "opt-1", widgetKey: "opt_stats", x: 0, y: 0, w: 4, h: 2 }],
  };
  assert.equal(dashboardConfigurationInputSchema.safeParse(valid).success, true);
  assert.equal(dashboardConfigurationInputSchema.safeParse({
    ...valid,
    layout: [{ ...valid.layout[0], x: -1 }],
  }).success, false);
  assert.equal(dashboardConfigurationInputSchema.safeParse({
    ...valid,
    widgets: [{ ...valid.widgets[0], id: "different" }],
  }).success, false);
});

test("config filtering hides ungranted widgets and their corresponding layout", () => {
  const config = {
    layout: [{ i: "one" }, { i: "two" }],
    widgets: [
      { id: "one", widgetKey: "opt_stats" },
      { id: "two", widgetKey: "warehouse_balances" },
    ],
  };
  assert.deepEqual(filterDashboardConfiguration(config, new Set(["opt_stats"])), {
    layout: [{ i: "one" }],
    widgets: [{ id: "one", widgetKey: "opt_stats" }],
  });
});
