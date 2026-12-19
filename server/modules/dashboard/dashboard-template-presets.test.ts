import assert from "node:assert/strict";
import test from "node:test";
import { customWidgetConfigSchema } from "./custom-widget-contract";
import {
  getRoleDefaultRecipes,
  getVirtualDashboardTemplates,
} from "./dashboard-template-presets";

test("new role defaults only include permission-approved configurable recipes", () => {
  const recipes = getRoleDefaultRecipes({
    permissions: ["refueling.view"],
    isSuperuser: false,
  });

  assert.deepEqual(
    recipes.map((recipe) => recipe.metricKey),
    ["refueling.revenue", "records.refueling"],
  );
  assert.ok(recipes.every((recipe) => customWidgetConfigSchema.safeParse(recipe.defaultConfig).success));
});

test("modern system and role templates expose metric-based widget recipes", () => {
  const templates = getVirtualDashboardTemplates({
    roleId: "00000000-0000-4000-8000-000000000001",
    roleName: "Проверочная роль",
    permissions: [
      "opt.view",
      "refueling.view",
      "warehouses.view",
      "movement.view",
      "planning.view",
      "planning-monthly.view",
      "transportation.view",
      "exchange-advances.view",
      "abroad.view",
      "counterparties.view",
    ],
    isSuperuser: false,
  });

  assert.ok(templates.some((template) => template.category === "system"));
  assert.ok(templates.some((template) => template.category === "role"));
  assert.ok(templates.every((template) => template.isVirtual && template.isSystem));
  assert.ok(templates.every((template) => template.widgets.length > 0));
  assert.ok(templates.every((template) =>
    template.recipes.every((recipe) => customWidgetConfigSchema.safeParse(recipe.defaultConfig).success),
  ));
  assert.ok(templates.every((template) =>
    template.widgets.every((widget) => widget.metricKey && widget.visualization && !("widgetKey" in widget)),
  ));
});
