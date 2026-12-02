import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_ROLES } from "@shared/schema";
import {
  buildOnboardingScenario,
  getOnboardingStepCatalogError,
  ONBOARDING_EDITOR_TARGETS,
  ONBOARDING_TOUR_KEY,
  ONBOARDING_TOUR_VERSION,
} from "./onboarding-catalog";

test("all ten default roles receive a versioned scenario with stable help targets", () => {
  assert.equal(DEFAULT_ROLES.length, 10);
  for (const role of DEFAULT_ROLES) {
    const scenario = buildOnboardingScenario(role.name, []);
    assert.equal(scenario.tourKey, ONBOARDING_TOUR_KEY);
    assert.equal(scenario.version, ONBOARDING_TOUR_VERSION);
    assert.ok(scenario.steps.some((step) => step.id === "home"));
    assert.ok(scenario.steps.some((step) => step.id === "activity"));
    assert.ok(scenario.steps.some((step) => step.id === "reopen-training"));
    assert.ok(scenario.intro.length > 0);
  }
});

test("role tours include only sections and actions granted by permissions", () => {
  const scenario = buildOnboardingScenario("Менеджер", [
    "opt.view",
    "opt.create",
    "reports.view",
  ]);

  const operations = scenario.steps.find((step) => step.id === "section-operations");
  const reports = scenario.steps.find((step) => step.id === "section-reports");
  const data = scenario.steps.find((step) => step.id === "section-data");

  assert.ok(operations);
  assert.match(operations.description, /ОПТ \(создание\)/);
  assert.doesNotMatch(operations.description, /Заправка ВС|удаление/);
  assert.ok(reports);
  assert.equal(data, undefined);
  assert.equal(scenario.steps.some((step) => step.id === "section-admin"), false);
});

test("planning onboarding follows individual page access and preserves legacy roles", () => {
  const pageLabel = (permissions: string[]) =>
    buildOnboardingScenario("Планировщик", permissions)
      .steps.find((step) => step.id === "section-planning")?.description ?? "";

  const monthlyOnly = pageLabel(["planning-monthly.view"]);
  assert.match(monthlyOnly, /Планирование ежем\./);
  assert.doesNotMatch(monthlyOnly, /БДР|План Логистики/);

  const budgetOnly = pageLabel(["budget.view"]);
  assert.match(budgetOnly, /БДР/);
  assert.doesNotMatch(budgetOnly, /Планирование ежем\.|План Логистики/);

  const logisticsOnly = pageLabel(["planning-logistics.view"]);
  assert.match(logisticsOnly, /План Логистики/);
  assert.doesNotMatch(logisticsOnly, /Планирование ежем\.|БДР/);

  const legacy = pageLabel(["planning.view"]);
  assert.match(legacy, /Планирование ежем\./);
  assert.match(legacy, /БДР/);
  assert.match(legacy, /План Логистики/);
});

test("editor targets use stable, unique data-tour selectors and permission names", () => {
  const selectors = ONBOARDING_EDITOR_TARGETS.map((target) => target.target);
  assert.equal(new Set(selectors).size, selectors.length);
  assert.ok(selectors.every((target) => /^\[data-tour="[a-z0-9-]+"\]$/.test(target)));

  const operations = ONBOARDING_EDITOR_TARGETS.find((target) => target.label === "Операции");
  assert.deepEqual(
    operations?.permissions.map((permission) => permission.value),
    ["opt.view", "refueling.view", "movement.view", "rent.view", "transportation.view"],
  );
  assert.equal(getOnboardingStepCatalogError({
    id: "valid",
    target: '[data-tour="group-operations"]',
    title: "Операции",
    description: "Откройте подходящий раздел.",
    requiredPermissions: ["opt.view"],
  }), null);
  assert.match(getOnboardingStepCatalogError({
    id: "removed",
    target: '[data-tour="removed-section"]',
    title: "Удалённый раздел",
    description: "Старый шаг.",
  }) ?? "", /недоступна/);
  assert.match(getOnboardingStepCatalogError({
    id: "wrong-permission",
    target: '[data-tour="group-operations"]',
    title: "Операции",
    description: "Неверное условие.",
    requiredPermissions: ["reports.view"],
  }) ?? "", /не подходят/);
});

test("each editor target still exists in its owning interface module", () => {
  const source = [
    "client/src/components/app-sidebar.tsx",
    "client/src/components/role-onboarding.tsx",
    "client/src/App.tsx",
  ].map((path) => readFileSync(path, "utf8")).join("\n");

  for (const target of ONBOARDING_EDITOR_TARGETS) {
    const slug = target.target.match(/data-tour="([a-z0-9-]+)"/)?.[1];
    assert.ok(slug, `Expected a stable target ID for ${target.label}`);
    assert.ok(
      source.includes(`data-tour="${slug}"`),
      `The ${target.label} target (${slug}) must still be registered in the app.`,
    );
  }
});

test("administrator and CEO scenarios follow the same superuser permission rule as the app", () => {
  for (const roleName of ["Админ", "Ген.дир"]) {
    const scenario = buildOnboardingScenario(roleName, []);
    assert.ok(scenario.steps.some((step) => step.id === "section-admin"));
    assert.ok(scenario.steps.some((step) => step.id === "section-finance"));
    assert.match(
      scenario.steps.find((step) => step.id === "section-admin")?.description ?? "",
      /удаление/,
    );
    assert.doesNotMatch(
      scenario.steps.find((step) => step.id === "section-admin")?.description ?? "",
      /Виджеты/,
    );
  }
});
