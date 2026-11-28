import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ROLES } from "@shared/schema";
import {
  buildOnboardingScenario,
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

test("administrator and CEO scenarios follow the same superuser permission rule as the app", () => {
  for (const roleName of ["Админ", "Ген.дир"]) {
    const scenario = buildOnboardingScenario(roleName, []);
    assert.ok(scenario.steps.some((step) => step.id === "section-admin"));
    assert.ok(scenario.steps.some((step) => step.id === "section-finance"));
    assert.match(
      scenario.steps.find((step) => step.id === "section-admin")?.description ?? "",
      /удаление/,
    );
  }
});
