import assert from "node:assert/strict";
import test from "node:test";
import {
  addMonths,
  formatMonthLabel,
  getDashboardMonthPeriod,
  getMonthBounds,
  getRecentMonthKeys,
  normalizeDashboardMonthState,
} from "./dashboard-period";

test("dashboard month periods cover complete months, including leap years", () => {
  assert.deepEqual(getMonthBounds("2024-02"), { from: "2024-02-01", to: "2024-02-29" });
  assert.deepEqual(getMonthBounds("2025-02"), { from: "2025-02-01", to: "2025-02-28" });
});

test("dashboard comparison uses a separately selected full month", () => {
  assert.deepEqual(getDashboardMonthPeriod("2026-03", true, "2025-11"), {
    from: "2026-03-01",
    to: "2026-03-31",
    compareFrom: "2025-11-01",
    compareTo: "2025-11-30",
  });
  assert.deepEqual(getDashboardMonthPeriod("2026-03", false, "2025-11"), {
    from: "2026-03-01",
    to: "2026-03-31",
  });
});

test("quick months and month labels stay in Russian across year boundaries", () => {
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.deepEqual(getRecentMonthKeys("2026-01", 3), ["2026-01", "2025-12", "2025-11"]);
  assert.match(formatMonthLabel("2026-01", { year: true }), /январь 2026/);
});

test("legacy date range state migrates to a past month and preserves comparison", () => {
  assert.deepEqual(normalizeDashboardMonthState({
    dashboardMonth: "2026-12",
    useCustomPeriod: true,
    dashboardFrom: "2026-10-12",
    dashboardTo: "2026-11-02",
    comparePreviousMonth: true,
  }, new Date(2026, 11, 16)), {
    dashboardMonth: "2026-10",
    compareWithMonth: true,
    compareMonth: "2026-09",
  });
});

test("future and same-month comparisons are normalized safely", () => {
  assert.deepEqual(normalizeDashboardMonthState({
    dashboardMonth: "2027-02",
    compareWithMonth: true,
    compareMonth: "2027-03",
  }, new Date(2026, 11, 16)), {
    dashboardMonth: "2026-12",
    compareWithMonth: true,
    compareMonth: "2026-11",
  });
});
