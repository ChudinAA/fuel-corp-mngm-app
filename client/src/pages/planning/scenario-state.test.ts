import assert from "node:assert/strict";
import test from "node:test";
import { resolvePlanningScenarioSelection } from "./scenario-state";

const available = new Set(["scenario-a", "scenario-b"]);

test("restores the user's saved alternative instead of the last synced scenario", () => {
  assert.equal(
    resolvePlanningScenarioSelection("scenario-b", "scenario-a", available),
    "scenario-b",
  );
});

test("a saved main scenario remains selected over an alternative sync", () => {
  assert.equal(resolvePlanningScenarioSelection("", "scenario-a", available), null);
});

test("missing or stale selections safely use the available synced scenario", () => {
  assert.equal(resolvePlanningScenarioSelection(undefined, "scenario-a", available), "scenario-a");
  assert.equal(resolvePlanningScenarioSelection("removed-scenario", "scenario-a", available), "scenario-a");
  assert.equal(resolvePlanningScenarioSelection("removed-scenario", null, available), null);
});
