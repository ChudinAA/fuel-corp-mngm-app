import test from "node:test";
import assert from "node:assert/strict";
import {
  getNomenclatureOptions,
  getNomenclatureSelection as choose,
  shouldPreserveLegacyNomenclatureSelection as shouldPreserveLegacy,
} from "./nomenclature-selection";

const items = [
  { id: "fuel", productType: "kerosene", unitId: "unit-fuel", isDefault: true },
  { id: "fuel-other", productType: "kerosene", unitId: "unit-fuel-other", isDefault: false },
  { id: "service", productType: "service", unitId: "unit-service", isDefault: true },
  { id: "unitless", productType: "kerosene", unitId: null, isDefault: true },
];

test("loading never clears a selected item", () => {
  assert.equal(choose([], "kerosene", "fuel", false), undefined);
});
test("empty list does not repeatedly write an empty value and trigger validation", () => {
  for (const value of ["", undefined, null]) {
    assert.equal(choose([], "kerosene", value, true), undefined);
  }
});
test("new forms select the matching product default once", () => {
  assert.equal(choose(items, "kerosene", "", true), "fuel");
  assert.equal(choose(items, "kerosene", "fuel", true), undefined);
});
test("a valid manual choice is preserved", () => {
  assert.equal(choose(items, "kerosene", "fuel-other", true), undefined);
});
test("changing product selects the new product default", () => {
  assert.equal(choose(items, "service", "fuel", true), "service");
});
test("changing product without a default clears an invalid selection once", () => {
  assert.equal(choose(items, "pvkj", "fuel", true), "");
  assert.equal(choose(items, "pvkj", "", true), undefined);
});
test("historical empty selection is not inferred from the current default", () => {
  assert.equal(choose(items, "kerosene", "", true, true), undefined);
});
test("legacy empty selection is preserved only while its product type is unchanged", () => {
  const legacyEdit = {
    isEditing: true,
    currentNomenclatureId: null,
    currentProductType: "kerosene",
    originalProductType: "kerosene",
  };
  assert.equal(shouldPreserveLegacy(legacyEdit), true);
  assert.equal(
    shouldPreserveLegacy({
      ...legacyEdit,
      currentProductType: "pvkj",
    }),
    false,
  );
  const changedProductType = {
    ...legacyEdit,
    currentProductType: "service",
  };
  assert.equal(
    choose(
      items,
      changedProductType.currentProductType,
      "",
      true,
      shouldPreserveLegacy(changedProductType),
    ),
    "service",
  );
});
test("new records and selected legacy records do not preserve a missing selection", () => {
  assert.equal(
    shouldPreserveLegacy({
      isEditing: false,
      currentNomenclatureId: null,
      currentProductType: "kerosene",
      originalProductType: "kerosene",
    }),
    false,
  );
  assert.equal(
    shouldPreserveLegacy({
      isEditing: true,
      currentNomenclatureId: "fuel",
      currentProductType: "kerosene",
      originalProductType: "kerosene",
    }),
    false,
  );
});
test("integration kind codes are never used as product types", () => {
  assert.equal(choose([{ id: "unmapped", isDefault: true }], "kerosene", "", true), undefined);
});
test("a default without a unit is never selected for an operation", () => {
  assert.equal(
    choose([
      { id: "unitless-default", productType: "kerosene", unitId: null, isDefault: true },
      { id: "complete", productType: "kerosene", unitId: "unit-id", isDefault: true },
    ], "kerosene", "", true),
    "complete",
  );
});
test("an unchanged historical selection without a unit is displayed but not selectable", () => {
  const options = getNomenclatureOptions(items, "kerosene", "unitless");
  assert.deepEqual(options.map((item) => item.id), ["fuel", "fuel-other", "unitless"]);
  assert.equal(choose(items, "kerosene", "unitless", true), undefined);
});
