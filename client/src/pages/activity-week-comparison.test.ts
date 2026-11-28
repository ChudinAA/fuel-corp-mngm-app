import assert from "node:assert/strict";
import test from "node:test";
import { formatActivityWeekComparison } from "./activity-week-comparison";

const baseWeek = {
  weekStart: "2026-11-16",
  previousWeekStart: "2026-11-09",
  comparisonFrom: "2026-11-09",
  comparisonTo: "2026-11-15",
  isPartial: false,
  isCurrentWeek: false,
} as const;

test("weekly comparison UI clearly shows previous duration and positive or negative change", () => {
  assert.deepEqual(formatActivityWeekComparison({
    ...baseWeek,
    seconds: 5_400,
    previousSeconds: 1_200,
    changeSeconds: 4_200,
    comparisonPeriod: "full_week",
  }), {
    previous: "0 ч 20 мин",
    change: "+1 ч 10 мин",
    note: "Сравнение с полной предыдущей неделей.",
  });

  assert.deepEqual(formatActivityWeekComparison({
    ...baseWeek,
    seconds: 1_200,
    previousSeconds: 5_400,
    changeSeconds: -4_200,
    comparisonPeriod: "full_week",
  }), {
    previous: "1 ч 30 мин",
    change: "−1 ч 10 мин",
    note: "Сравнение с полной предыдущей неделей.",
  });
});

test("weekly comparison UI explains a zero baseline and incomplete current week", () => {
  assert.deepEqual(formatActivityWeekComparison({
    ...baseWeek,
    seconds: 300,
    previousSeconds: 0,
    changeSeconds: 300,
    comparisonPeriod: "current_week_partial",
    isPartial: true,
    isCurrentWeek: true,
  }), {
    previous: "0 ч 00 мин — активность не зафиксирована",
    change: "+0 ч 05 мин",
    note: "Текущая неделя неполная — сравнение за те же дни прошлой недели.",
  });
});
