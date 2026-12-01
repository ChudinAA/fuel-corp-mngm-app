import assert from "node:assert/strict";
import test from "node:test";
import { nomenclatureSyncItemSchema } from "./catalog-sync-contract";

const base = {
  id_1c: "fca98c0c-18dd-4a61-b53c-e8169a8eb0a0",
  name: "Номенклатура",
};

test("nomenclature sync accepts omitted type, unit, and product type", () => {
  assert.deepEqual(nomenclatureSyncItemSchema.parse(base), base);
});

test("legacy product_type remains accepted temporarily but no longer required", () => {
  assert.equal(
    nomenclatureSyncItemSchema.parse({ ...base, product_type: "kerosene" }).product_type,
    "kerosene",
  );
});

test("optional 1C links accept explicit nulls", () => {
  const parsed = nomenclatureSyncItemSchema.parse({
    ...base,
    nomenclature_type_id_1c: null,
    unit_id_1c: null,
  });
  assert.equal(parsed.nomenclature_type_id_1c, null);
  assert.equal(parsed.unit_id_1c, null);
});

test("optional 1C links accept valid external IDs", () => {
  const parsed = nomenclatureSyncItemSchema.parse({
    ...base,
    nomenclature_type_id_1c: "b4a93fe0-244d-43b7-90cc-8cd1b1f6bc95",
    unit_id_1c: "b2765c52-712a-4fee-a7a0-1c2525482a9b",
  });
  assert.ok(parsed.nomenclature_type_id_1c);
  assert.ok(parsed.unit_id_1c);
});
