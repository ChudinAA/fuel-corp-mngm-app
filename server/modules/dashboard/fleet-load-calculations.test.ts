import assert from "node:assert/strict";
import test from "node:test";
import { calculateFleetVehicleLoad, inclusiveDateRange } from "./fleet-load-calculations";

test("fleet load unions overlapping routes and excludes repair and maintenance windows", () => {
  const period = inclusiveDateRange("2026-01-01", "2026-01-31");
  const firstRoute = inclusiveDateRange("2026-01-02", "2026-01-03");
  const overlappingRoute = inclusiveDateRange("2026-01-03", "2026-01-04");
  const repair = inclusiveDateRange("2026-01-02", "2026-01-02");
  const maintenance = inclusiveDateRange("2026-01-04", "2026-01-04");

  assert.ok(period && firstRoute && overlappingRoute && repair && maintenance);
  const result = calculateFleetVehicleLoad({
    period,
    repairIntervals: [repair],
    maintenanceIntervals: [maintenance],
    otherUnavailableIntervals: [],
    routes: [
      { ...firstRoute, cargoTonnes: 8 },
      { ...firstRoute, cargoTonnes: 4 },
      { ...overlappingRoute, cargoTonnes: 5 },
    ],
    capacityTonnes: 10,
  });

  assert.equal(result.availableHours, 29 * 24);
  assert.equal(result.occupiedHours, 24);
  assert.equal(result.usedCapacityTonnesHours, 8 * 24);
  assert.equal(result.availableCapacityTonnesHours, 10 * 29 * 24);
  assert.equal(result.repairUnavailableHours, 24);
  assert.equal(result.maintenanceUnavailableHours, 24);
  assert.equal(result.hasRoute, true);
});
