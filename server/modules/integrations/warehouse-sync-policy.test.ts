import assert from "node:assert/strict";
import test from "node:test";
import { EQUIPMENT_TYPE, WAREHOUSE_1C_TYPE } from "@shared/constants";
import {
  canSyncMobileTankOverLegacyEquipmentLink,
  getMobileTankLinkConflict,
  getWarehouseSyncTarget,
} from "./warehouse-sync-policy";

test("mobile_tank sync targets warehouses, never equipment", () => {
  assert.equal(getWarehouseSyncTarget(WAREHOUSE_1C_TYPE.MOBILE_TANK), "warehouses");
});

test("mobile_tank requires an explicit link to a base warehouse", () => {
  assert.equal(
    getMobileTankLinkConflict(WAREHOUSE_1C_TYPE.MOBILE_TANK, null)?.code,
    "mobile_tank_requires_manual_base_link",
  );
  assert.equal(
    getMobileTankLinkConflict(WAREHOUSE_1C_TYPE.MOBILE_TANK, { equipmentType: EQUIPMENT_TYPE.COMMON })?.code,
    "mobile_tank_requires_base_warehouse",
  );
  assert.equal(
    getMobileTankLinkConflict(WAREHOUSE_1C_TYPE.MOBILE_TANK, { equipmentType: EQUIPMENT_TYPE.LIK }),
    null,
  );
});

test("other 1C warehouse types keep their existing matching behavior", () => {
  assert.equal(getMobileTankLinkConflict(WAREHOUSE_1C_TYPE.STATIONARY, null), null);
  assert.equal(getWarehouseSyncTarget(WAREHOUSE_1C_TYPE.STATIONARY), "warehouses");
});

test("a manually linked LIK warehouse can sync while preserving its legacy equipment ID", () => {
  assert.equal(canSyncMobileTankOverLegacyEquipmentLink(
    WAREHOUSE_1C_TYPE.MOBILE_TANK,
    { equipmentType: EQUIPMENT_TYPE.LIK },
  ), true);
  assert.equal(canSyncMobileTankOverLegacyEquipmentLink(
    WAREHOUSE_1C_TYPE.MOBILE_TANK,
    { equipmentType: EQUIPMENT_TYPE.COMMON },
  ), false);
  assert.equal(canSyncMobileTankOverLegacyEquipmentLink(
    WAREHOUSE_1C_TYPE.STATIONARY,
    { equipmentType: EQUIPMENT_TYPE.LIK },
  ), false);
});
