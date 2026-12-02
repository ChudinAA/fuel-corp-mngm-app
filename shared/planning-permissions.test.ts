import assert from "node:assert/strict";
import test from "node:test";
import {
  expandLegacyPlanningViewPermission,
  PLANNING_PAGE_VIEW_PERMISSIONS,
  roleHasPermission,
} from "./planning-permissions";

test("legacy planning.view grants all three page views, but no action rights", () => {
  for (const permission of PLANNING_PAGE_VIEW_PERMISSIONS) {
    assert.equal(roleHasPermission(["planning.view"], permission), true);
  }
  assert.equal(roleHasPermission(["planning.view"], "planning.create"), false);
});

test("new planning page views remain independent", () => {
  for (const permission of PLANNING_PAGE_VIEW_PERMISSIONS) {
    const permissions = [permission];
    assert.equal(roleHasPermission(permissions, permission), true);
    for (const otherPermission of PLANNING_PAGE_VIEW_PERMISSIONS) {
      if (otherPermission !== permission) {
        assert.equal(roleHasPermission(permissions, otherPermission), false);
      }
    }
  }
});

test("saving a legacy role expands planning.view to explicit page permissions", () => {
  const original = ["planning.view", "planning.create", "planning.allocate"];
  const expanded = expandLegacyPlanningViewPermission(original);
  assert.deepEqual(
    [...(expanded ?? [])].sort(),
    [...PLANNING_PAGE_VIEW_PERMISSIONS, "planning.create", "planning.allocate"].sort(),
  );
  assert.deepEqual(original, ["planning.view", "planning.create", "planning.allocate"]);
});
