import assert from "node:assert/strict";
import test from "node:test";
import { withNomenclatureUnitSnapshot } from "./nomenclature-unit-snapshot";

const unitInfo = (code: string) => async () => ({ unitInternationalCode: code });

test("converts tonne economics to the nomenclature's kilogram quantity", async () => {
  const row = await withNomenclatureUnitSnapshot(
    { nomenclatureId: "n", quantityTonnes: 1.25 },
    unitInfo("KGM"),
  );
  assert.equal(row.nomenclatureUnitCode, "KGM");
  assert.equal(row.nomenclatureQuantity, 1_250);
});

test("keeps tonne and liter quantities in their selected units", async () => {
  const tonne = await withNomenclatureUnitSnapshot(
    { nomenclatureId: "t", quantityTonnes: 1.25 },
    unitInfo("TNE"),
  );
  const liter = await withNomenclatureUnitSnapshot(
    { nomenclatureId: "l", quantityLiters: 725.5, quantityTonnes: 0.6 },
    unitInfo("LTR"),
  );
  assert.equal(tonne.nomenclatureQuantity, 1.25);
  assert.equal(liter.nomenclatureQuantity, 725.5);
});

test("preserves explicit piece counts without changing tonne economics", async () => {
  const row = await withNomenclatureUnitSnapshot(
    { nomenclatureId: "p", quantityTonnes: 0, nomenclatureQuantity: 3 },
    unitInfo("PCE"),
  );
  assert.equal(row.nomenclatureUnitCode, "PCE");
  assert.equal(row.nomenclatureQuantity, 3);
  assert.equal(row.quantityTonnes, 0);
});
