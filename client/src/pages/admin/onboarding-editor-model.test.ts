import assert from "node:assert/strict";
import test from "node:test";
import {
  getStepsForRole,
  getStepCatalogError,
  getStepPermissions,
  type OnboardingEditorCatalog,
  type OnboardingStepDraft,
} from "./onboarding-editor-model";

const catalog: OnboardingEditorCatalog = {
  targets: [
    {
      target: '[data-tour="group-operations"]',
      label: "Операции",
      section: "Разделы меню",
      description: "Операционные страницы.",
      permissions: [
        { value: "opt.view", label: "ОПТ", section: "Операции" },
        { value: "refueling.view", label: "Заправка ВС", section: "Операции" },
      ],
    },
    {
      target: '[data-tour="dashboard-link"]',
      label: "Дашборд",
      section: "Навигация",
      description: "Главная страница.",
      permissions: [],
    },
  ],
  permissions: [],
};

const operationStep: OnboardingStepDraft = {
  id: "operations",
  target: '[data-tour="group-operations"]',
  title: "Операции",
  description: "Откройте нужный раздел.",
  requiredPermissions: ["opt.view", "refueling.view"],
};

test("step access accepts either selected permission and treats superusers consistently", () => {
  assert.equal(getStepsForRole([operationStep], {
    roleName: "Менеджер",
    rolePermissions: ["refueling.view"],
  }).length, 1);
  assert.equal(getStepsForRole([operationStep], {
    roleName: "Менеджер",
    rolePermissions: ["reports.view"],
  }).length, 0);
  assert.equal(getStepsForRole([operationStep], {
    roleName: "Админ",
    rolePermissions: [],
  }).length, 1);
});

test("legacy single permission is normalized and invalid targets or conditions are reported", () => {
  assert.deepEqual(getStepPermissions({
    ...operationStep,
    requiredPermissions: undefined,
    requiredPermission: "opt.view",
  }), ["opt.view"]);
  assert.equal(getStepCatalogError(operationStep, catalog), null);
  assert.match(getStepCatalogError({
    ...operationStep,
    target: '[data-tour="removed-section"]',
  }, catalog) ?? "", /недоступна/);
  assert.match(getStepCatalogError({
    ...operationStep,
    requiredPermissions: ["reports.view"],
  }, catalog) ?? "", /не подходят/);
  assert.match(getStepCatalogError({
    ...operationStep,
    requiredPermissions: [],
  }, catalog) ?? "", /хотя бы одно право/);
});
