import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDashboardConfiguration,
  getDashboardWidgetSize,
  orderDashboardWidgets,
  resizeDashboardWidget,
} from "./dashboard-layout";
import type { DashboardConfiguration } from "./types";

const configuration: DashboardConfiguration = {
  id: "config",
  userId: "user",
  isDefault: false,
  configVersion: 1,
  createdAt: "2026-01-01",
  layout: [
    { i: "second", x: 0, y: 3, w: 8, h: 3 },
    { i: "first", x: 4, y: 0, w: 4, h: 2 },
  ],
  widgets: [
    { id: "second", widgetKey: "refueling_stats", x: 0, y: 3, w: 6, h: 2 },
    { id: "first", widgetKey: "opt_stats", x: 4, y: 0, w: 4, h: 2, config: { source: "legacy" } },
  ],
};

test("legacy dashboard grids retain ordering, filters, and nearest preset sizes", () => {
  const ordered = orderDashboardWidgets(configuration);
  assert.deepEqual(ordered.map((widget) => widget.id), ["first", "second"]);
  assert.deepEqual(ordered.map(getDashboardWidgetSize), ["compact", "standard"]);
  assert.deepEqual(ordered[0].config, { source: "legacy" });
  assert.deepEqual(orderDashboardWidgets(null), []);
});

test("dashboard size presets preserve the widget identity and configuration", () => {
  const widget = configuration.widgets[1];
  const resized = resizeDashboardWidget(widget, "wide");
  assert.deepEqual(
    { id: resized.id, widgetKey: resized.widgetKey, config: resized.config, w: resized.w, h: resized.h },
    { id: "first", widgetKey: "opt_stats", config: { source: "legacy" }, w: 12, h: 4 },
  );
});

test("saved dashboard positions follow the visible order without overlapping rows", () => {
  const payload = buildDashboardConfiguration(orderDashboardWidgets(configuration));
  assert.deepEqual(payload.layout.map(({ i, x, y }) => ({ i, x, y })), [
    { i: "first", x: 0, y: 0 },
    { i: "second", x: 0, y: 2 },
  ]);
  assert.deepEqual(payload.widgets[0].config, { source: "legacy" });
});

test("saved hidden series remain isolated to their dashboard widget", () => {
  const widgets = [
    {
      id: "custom-first",
      widgetKey: "custom-opt-first",
      x: 0,
      y: 0,
      w: 6,
      h: 3,
      config: { hiddenComparisonSeries: ["2026-01"], hiddenWarehouseProductSeries: ["warehouse-a"] },
    },
    {
      id: "custom-second",
      widgetKey: "custom-opt-second",
      x: 0,
      y: 3,
      w: 6,
      h: 3,
      config: { hiddenComparisonSeries: ["2026-02"] },
    },
  ];

  const payload = buildDashboardConfiguration(widgets);
  assert.deepEqual(payload.widgets.map(({ id, config }) => ({ id, config })), [
    {
      id: "custom-first",
      config: { hiddenComparisonSeries: ["2026-01"], hiddenWarehouseProductSeries: ["warehouse-a"] },
    },
    { id: "custom-second", config: { hiddenComparisonSeries: ["2026-02"] } },
  ]);
});
