import assert from "node:assert/strict";
import test from "node:test";
import {
  assistantModules,
  analyticsSummaryToolInputSchema,
  assistantQuestionSchema,
  getPermittedAssistantModules,
  isRealIsoDate,
} from "./assistant-contract";

test("assistant question is trimmed and bounded", () => {
  assert.deepEqual(assistantQuestionSchema.parse({ question: "  Сводка за месяц  " }), {
    question: "Сводка за месяц",
  });
  assert.equal(assistantQuestionSchema.safeParse({ question: "no" }).success, false);
  assert.equal(assistantQuestionSchema.safeParse({ question: "x".repeat(2_001) }).success, false);
  assert.equal(assistantQuestionSchema.safeParse({ question: "Отчёт", sql: "select *" }).success, false);
});

test("assistant analytics tool accepts only real dates and supported modules", () => {
  assert.equal(isRealIsoDate("2024-02-29"), true);
  assert.equal(isRealIsoDate("2025-02-29"), false);
  assert.equal(analyticsSummaryToolInputSchema.safeParse({
    module: "opt",
    startDate: "2026-01-01",
    endDate: "2026-03-31",
  }).success, true);
  assert.equal(analyticsSummaryToolInputSchema.safeParse({
    module: "exchange",
    startDate: "2026-01-01",
    endDate: "2026-01-31",
  }).success, true);
  assert.equal(analyticsSummaryToolInputSchema.safeParse({
    module: "abroad",
    startDate: "2026-01-01",
    endDate: "2026-01-31",
  }).success, true);
  for (const module of ["cashflow", "warehouse", "planning", "budget"] as const) {
    assert.equal(analyticsSummaryToolInputSchema.safeParse({
      module,
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    }).success, true);
  }
  assert.equal(analyticsSummaryToolInputSchema.safeParse({
    module: "cashflow",
    startDate: "2026-01-01",
    endDate: "2026-01-31",
    sql: "select * from users",
  }).success, false);
});

test("assistant analytics tool rejects reversed and overlong periods", () => {
  assert.equal(analyticsSummaryToolInputSchema.safeParse({
    module: "refueling",
    startDate: "2026-02-01",
    endDate: "2026-01-31",
  }).success, false);
  assert.equal(analyticsSummaryToolInputSchema.safeParse({
    module: "opt",
    startDate: "2026-01-01",
    endDate: "2026-04-03",
  }).success, false);
});

test("assistant tools are limited to the user's report modules", () => {
  assert.deepEqual(getPermittedAssistantModules("Менеджер", ["opt.view", "reports.view"]), ["opt"]);
  assert.deepEqual(getPermittedAssistantModules("Оператор", ["refueling.view"]), ["refueling"]);
  assert.deepEqual(getPermittedAssistantModules("Зарубежный оператор", ["abroad.view"]), ["abroad"]);
  assert.deepEqual(getPermittedAssistantModules("Финансист", ["finance.view"]), ["cashflow"]);
  assert.deepEqual(getPermittedAssistantModules("Склад", ["warehouses.view"]), ["warehouse"]);
  assert.deepEqual(getPermittedAssistantModules("Планировщик", ["planning.view"]), ["planning"]);
  assert.deepEqual(getPermittedAssistantModules("Планировщик", ["planning-monthly.view"]), ["planning"]);
  assert.deepEqual(getPermittedAssistantModules("Логист", ["planning-logistics.view"]), []);
  assert.deepEqual(getPermittedAssistantModules("Бюджетчик", ["budget.view"]), ["budget"]);
  assert.deepEqual(getPermittedAssistantModules("Биржа", ["exchange-deals.view"]), ["exchange"]);
  assert.deepEqual(getPermittedAssistantModules("Биржа", ["exchange.view"]), []);
  assert.deepEqual(getPermittedAssistantModules("Менеджер", ["refueling.view"]), ["refueling"]);
  assert.deepEqual(getPermittedAssistantModules("Менеджер", ["abroad.view"]), ["abroad"]);
  assert.deepEqual(getPermittedAssistantModules("Админ", []), Object.keys(assistantModules));
  assert.deepEqual(getPermittedAssistantModules("Ген.дир", []), Object.keys(assistantModules));
  assert.deepEqual(getPermittedAssistantModules("Менеджер", ["reports.view"]), []);
});

test("assistant report sections declare module permissions, fixed metrics, and destinations", () => {
  for (const [module, definition] of Object.entries(assistantModules)) {
    assert.match(definition.permission, /^[a-z-]+\.view$/);
    assert.ok(definition.metrics.length > 0);
    assert.ok(definition.reportUrl.startsWith("/"));
    assert.equal(analyticsSummaryToolInputSchema.safeParse({
      module,
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    }).success, true);
  }
});
