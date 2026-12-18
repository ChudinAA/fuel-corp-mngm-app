import test from "node:test";
import assert from "node:assert/strict";
import { amountExcludingVat, amountOfStoredVat, amountOfVat, vatPerTonne } from "./vat";

test("splits VAT-inclusive amounts with percent-point rates", () => {
  assert.equal(amountExcludingVat(120, 20), 100);
  assert.equal(amountOfVat(120, 20), 20);
  assert.equal(vatPerTonne(12_000, 20), 2_000);
});

test("zero and absent VAT rates preserve the gross amount", () => {
  assert.equal(amountExcludingVat(125, 0), 125);
  assert.equal(amountOfVat(125, 0), 0);
  assert.equal(amountExcludingVat(125, null), 125);
  assert.equal(amountOfVat(125, undefined), 0);
});

test("rejects an invalid VAT percentage", () => {
  assert.throws(() => amountExcludingVat(120, 101), /between 0 and 100/);
});

test("subtracts an already-computed warehouse VAT amount", () => {
  assert.equal(amountOfStoredVat(600, 75), 525);
});
