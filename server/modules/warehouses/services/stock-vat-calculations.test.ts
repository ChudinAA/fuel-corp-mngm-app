import test from "node:test";
import assert from "node:assert/strict";
import { TRANSACTION_TYPE } from "@shared/constants";
import { calculateVatStockMovement } from "./stock-transaction-calculations";

test("blends incoming warehouse VAT per tonne by quantity", () => {
  const result = calculateVatStockMovement(
    { balance: 8, averageVatPerTonne: 2 },
    { transactionType: TRANSACTION_TYPE.RECEIPT, quantity: 4 },
    5,
  );
  assert.equal(result.balance, 12);
  assert.equal(result.averageVatPerTonne, 3);
});

test("transfer out and sale keep the remaining stock VAT average", () => {
  const result = calculateVatStockMovement(
    { balance: 12, averageVatPerTonne: 3 },
    { transactionType: TRANSACTION_TYPE.TRANSFER_OUT, quantity: -4 },
    0,
  );
  assert.equal(result.balance, 8);
  assert.equal(result.averageVatPerTonne, 3);
});
