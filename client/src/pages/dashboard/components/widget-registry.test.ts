import assert from "node:assert/strict";
import test from "node:test";
import { getWidgetComponent } from "./widget-registry";

test("custom widget registry recognizes current module-prefixed IDs and legacy IDs", () => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  assert.ok(getWidgetComponent(`custom-opt-${id}`));
  assert.ok(getWidgetComponent(`custom-refueling-${id}`));
  assert.ok(getWidgetComponent(`custom-warehouse-${id}`));
  assert.ok(getWidgetComponent(`custom-logistics-${id}`));
  assert.ok(getWidgetComponent(`custom-planning-${id}`));
  assert.ok(getWidgetComponent(`custom-exchange-${id}`));
  assert.ok(getWidgetComponent(`custom-abroad-${id}`));
  for (const module of [
    "movement",
    "exchange-deals",
    "abroad-advances",
    "budget",
    "prices",
    "delivery",
    "lik-refueling",
    "lik-movement",
    "equipment",
    "counterparties",
  ]) {
    assert.ok(getWidgetComponent(`custom-${module}-${id}`), `${module} custom widgets should be registered`);
  }
  assert.ok(getWidgetComponent(`custom-${id}`));
  assert.equal(getWidgetComponent("custom-opt-not-an-id"), null);
});
