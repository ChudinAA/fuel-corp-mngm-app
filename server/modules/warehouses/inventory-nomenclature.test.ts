import assert from "node:assert/strict";
import test from "node:test";
import { isInventoryNomenclatureCompatible } from "./inventory-nomenclature";

test("inventory accepts a unit-bearing nomenclature matching the selected product", () => {
  assert.equal(isInventoryNomenclatureCompatible({
    productType: "kerosene",
    unitId: "unit-id",
  }, "kerosene"), true);
});

test("inventory rejects wrong-product, unitless, or missing nomenclature", () => {
  assert.equal(isInventoryNomenclatureCompatible({
    productType: "pvkj",
    unitId: "unit-id",
  }, "kerosene"), false);
  assert.equal(isInventoryNomenclatureCompatible({
    productType: "kerosene",
    unitId: null,
  }, "kerosene"), false);
  assert.equal(isInventoryNomenclatureCompatible(null, "kerosene"), false);
});
