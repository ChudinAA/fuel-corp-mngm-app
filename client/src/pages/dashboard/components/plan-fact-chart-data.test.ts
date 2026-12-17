import assert from "node:assert/strict";
import test from "node:test";
import { buildPlanFactChartData, formatPlanFactTooltipValue } from "./plan-fact-chart-data";

test("plan/fact chart data keeps entity completion and allocation values", () => {
  const [warehouse] = buildPlanFactChartData([{
    label: "Склад Северный",
    plannedIncomeTonnes: 5,
    actualIncomeTonnes: 4,
    plannedExpenseTonnes: 6,
    actualExpenseTonnes: 9,
    allocatedVolumeTonnes: 7.25,
  }]);

  assert.equal(warehouse.incomeCompletionPercent, 80);
  assert.equal(warehouse.expenseCompletionPercent, 150);
  assert.equal(warehouse.allocatedVolumeTonnes, 7.25);
});

test("completion is omitted without a matching plan and tooltip units are correct", () => {
  const [airport] = buildPlanFactChartData([{ label: "Аэропорт Восточный", actualExpenseTonnes: 3 }]);
  assert.equal(airport.expenseCompletionPercent, null);
  assert.equal(airport.incomeCompletionPercent, null);
  assert.deepEqual(formatPlanFactTooltipValue(85, "Исполнение расходов"), ["85%", "Исполнение расходов"]);
  assert.deepEqual(formatPlanFactTooltipValue(12.5, "Выделенный объём"), ["12,5 т", "Выделенный объём"]);
});
