import assert from "node:assert/strict";
import test from "node:test";
import { getMatchingRoleTemplateNames } from "./template-display";

const roleTemplate = (id: string, roleId: string, layout = [{ i: "first", x: 0, y: 0 }]) => ({
  id,
  category: "role",
  roleId,
  configVersion: 2,
  layout,
  widgets: [{ id: "first", widgetKey: "opt_summary", x: 0, y: 0, config: { range: "month" } }],
});

test("role template comparison ignores role identity but compares complete layout and widgets", () => {
  const templates = [
    roleTemplate("one", "role-a"),
    roleTemplate("two", "role-b", [{ y: 0, x: 0, i: "first" }]),
    roleTemplate("three", "role-c", [{ i: "first", x: 2, y: 0 }]),
  ];

  assert.deepEqual(
    getMatchingRoleTemplateNames(templates[0], templates, new Map([
      ["role-b", "Бухгалтер"],
      ["role-c", "Логист"],
    ])),
    ["Бухгалтер"],
  );
});

test("role template comparison reports a removed role without treating it as a duplicate", () => {
  const template = roleTemplate("one", "role-a");
  const removedRoleTemplate = roleTemplate("two", "deleted-role");
  assert.deepEqual(
    getMatchingRoleTemplateNames(template, [template, removedRoleTemplate], new Map()),
    ["Роль удалена"],
  );
});
