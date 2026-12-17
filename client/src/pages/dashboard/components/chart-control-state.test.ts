import assert from "node:assert/strict";
import test from "node:test";
import { getNextChartControlState } from "./chart-control-state";

test("selecting a different chart enables it immediately", () => {
  assert.deepEqual(getNextChartControlState(true, "bar", "line"), {
    chartVisible: true,
    chartType: "line",
  });
});

test("selecting the active chart toggles visualization off", () => {
  assert.deepEqual(getNextChartControlState(true, "pie", "pie"), {
    chartVisible: false,
    chartType: "pie",
  });
  assert.deepEqual(getNextChartControlState(false, "pie", "pie"), {
    chartVisible: true,
    chartType: "pie",
  });
});
