import assert from "node:assert/strict";
import test from "node:test";
import {
  getWarehouseVatRateMismatchMessage,
  isWarehouseVatRateAssigned,
  sameVatRate,
  vatRateIdentityKey,
} from "./warehouse-vat-rate";

test("warehouse assignment uses the explicit assigned flag", () => {
  assert.equal(isWarehouseVatRateAssigned({ vatRateAssigned: true }), true);
  assert.equal(isWarehouseVatRateAssigned({ vatRateAssigned: false }), false);
  assert.equal(isWarehouseVatRateAssigned({}), false);
});

test("VAT identity requires the same 1C record and percentage", () => {
  assert.equal(sameVatRate({ vatRateId: "rate-a", vatRate: "20.0000" }, { vatRateId: "rate-a", vatRate: 20 }), true);
  assert.equal(sameVatRate({ vatRateId: "rate-a", vatRate: 20 }, { vatRateId: "rate-b", vatRate: 20 }), false);
  assert.equal(sameVatRate({ vatRateId: "rate-a", vatRate: 20 }, { vatRateId: "rate-a", vatRate: 10 }), false);
});

test("missing VAT is a distinct rate identity", () => {
  assert.equal(sameVatRate({}, { vatRateId: null, vatRate: null }), true);
  assert.equal(sameVatRate({}, { vatRateId: "rate-a", vatRate: 0 }), false);
  assert.notEqual(vatRateIdentityKey({}), vatRateIdentityKey({ vatRate: 0 }));
});

test("warehouse mismatch message identifies both rates", () => {
  assert.match(
    getWarehouseVatRateMismatchMessage(
      "Склад А",
      { vatRateId: "rate-a", vatRate: 20 },
      { vatRateId: "rate-b", vatRate: 10 },
    ) ?? "",
    /Склад А.*20%.*10%/,
  );
});
