import assert from "node:assert/strict";
import test from "node:test";
import { warehouseSyncBatchSchema } from "./catalog-sync-contract";

const sample = {
  id_1c: "e859af20-a9c8-46ed-a281-8a42103f7c08",
  warehouse_type: "stationary_warehouse",
  name: "Тестовый склад",
};

test("warehouse sync accepts each 1C warehouse type and optional fields", () => {
  for (const warehouse_type of [
    "supplier_warehouse",
    "custodian_warehouse",
    "stationary_warehouse",
    "mobile_tank",
  ]) {
    assert.equal(warehouseSyncBatchSchema.safeParse({
      items: [{ ...sample, warehouse_type }],
    }).success, true);
  }
});

test("warehouse sync validates related 1C IDs and rejects unknown properties", () => {
  assert.equal(warehouseSyncBatchSchema.safeParse({
    items: [{
      ...sample,
      counterparty_id_1c: "b10a8b22-31f7-4c18-b6e3-552ae6d7f821",
      responsible_person_name: "Иванов И.И.",
      responsible_person_position: "Заведующий",
    }],
  }).success, true);
  assert.equal(warehouseSyncBatchSchema.safeParse({
    items: [{ ...sample, counterparty_id_1c: "not-a-uuid" }],
  }).success, false);
  assert.equal(warehouseSyncBatchSchema.safeParse({
    items: [{ ...sample, warehouse_id: "untrusted" }],
  }).success, false);
});
