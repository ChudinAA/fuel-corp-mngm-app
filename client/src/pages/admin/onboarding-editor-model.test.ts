import assert from "node:assert/strict";
import test from "node:test";
import {
  clearOnboardingEditorDraft,
  createOnboardingEditorDraft,
  getStepsForRole,
  getStepCatalogError,
  getStepPermissions,
  readOnboardingEditorDraft,
  type OnboardingEditorCatalog,
  type OnboardingDraftStorage,
  type OnboardingStepDraft,
  writeOnboardingEditorDraft,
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

class MemoryStorage implements OnboardingDraftStorage {
  private values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  keys() {
    return [...this.values.keys()];
  }
}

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

test("onboarding drafts are stored and restored independently for each role", () => {
  const storage = new MemoryStorage();
  const salesDraft = createOnboardingEditorDraft(
    "sales role/1",
    "Продажи",
    "Добро пожаловать",
    [operationStep],
    1234,
  );
  const managerDraft = createOnboardingEditorDraft(
    "manager",
    "Руководитель",
    "Вступление",
    [],
    5678,
  );

  assert.equal(writeOnboardingEditorDraft(storage, salesDraft), true);
  assert.equal(writeOnboardingEditorDraft(storage, managerDraft), true);
  assert.deepEqual(readOnboardingEditorDraft(storage, salesDraft.roleId), salesDraft);
  assert.deepEqual(readOnboardingEditorDraft(storage, managerDraft.roleId), managerDraft);

  assert.equal(clearOnboardingEditorDraft(storage, salesDraft.roleId), true);
  assert.equal(readOnboardingEditorDraft(storage, salesDraft.roleId), null);
  assert.deepEqual(readOnboardingEditorDraft(storage, managerDraft.roleId), managerDraft);
});

test("invalid or mismatched local drafts are discarded rather than restored", () => {
  const storage = new MemoryStorage();
  assert.equal(writeOnboardingEditorDraft(storage, createOnboardingEditorDraft(
    "role-a",
    "Заголовок",
    "Вступление",
    [operationStep],
    1,
  )), true);

  const key = storage.keys()[0];
  storage.setItem(key, JSON.stringify({ roleId: "role-b", title: "x", intro: "x", steps: [], updatedAt: 1 }));
  assert.equal(readOnboardingEditorDraft(storage, "role-a"), null);
  assert.equal(storage.getItem(key), null);

  storage.setItem(key, "{not-json");
  assert.equal(readOnboardingEditorDraft(storage, "role-a"), null);
  assert.equal(storage.getItem(key), null);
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
