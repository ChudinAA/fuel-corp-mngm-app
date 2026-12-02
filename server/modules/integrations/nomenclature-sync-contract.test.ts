import assert from "node:assert/strict";
import test from "node:test";
import { nomenclatureSyncItemSchema, unitSyncItemSchema } from "./catalog-sync-contract";

const base = {
  id_1c: "fca98c0c-18dd-4a61-b53c-e8169a8eb0a0",
  name: "Номенклатура",
};

test("nomenclature sync accepts omitted type, unit, and product type", () => {
  assert.deepEqual(nomenclatureSyncItemSchema.parse(base), base);
});

test("legacy product_type accepts a valid value but remains optional", () => {
  assert.equal(
    nomenclatureSyncItemSchema.parse({ ...base, product_type: "kerosene" }).product_type,
    "kerosene",
  );
});

test("legacy product_type accepts explicit null", () => {
  assert.equal(nomenclatureSyncItemSchema.parse({ ...base, product_type: null }).product_type, null);
});

test("legacy product_type rejects invalid non-null values", () => {
  assert.equal(nomenclatureSyncItemSchema.safeParse({ ...base, product_type: "unknown" }).success, false);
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

test("unit sync normalizes the optional international code", () => {
  const parsed = unitSyncItemSchema.parse({
    id_1c: "5a96cf72-2bcf-4d5a-bdd8-1afc0d7a7712",
    short_name: "т",
    full_name: "тонна",
    international_code: "  tne ",
  });
  assert.equal(parsed.international_code, "TNE");
});

test("unit sync keeps the international code optional and rejects invalid formats", () => {
  const baseUnit = {
    id_1c: "5a96cf72-2bcf-4d5a-bdd8-1afc0d7a7712",
    short_name: "кг",
    full_name: "килограмм",
  };
  assert.equal(unitSyncItemSchema.parse(baseUnit).international_code, undefined);
  for (const internationalCode of ["TN", "TNEE", "ТНЕ", "T-E"]) {
    assert.equal(
      unitSyncItemSchema.safeParse({ ...baseUnit, international_code: internationalCode }).success,
      false,
      `${internationalCode} is not a three-character ASCII code`,
    );
  }
});
