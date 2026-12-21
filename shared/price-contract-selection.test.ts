import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getLatestPriceContract,
  getDefaultPriceContract,
  getMissingPriceContractDetails,
  isPriceContractRequired,
} from "./price-contract-selection";
import { COUNTERPARTY_TYPE } from "./constants";

test("latest contract date wins over number and database insertion time", () => {
  const rows = [
    { id: "old", contractNumber: "999", contractDate: "2026-01-01", createdAt: "2026-10-01" },
    { id: "new", contractNumber: "1", contractDate: "2026-02-01", createdAt: "2026-02-01" },
  ];
  assert.equal(getLatestPriceContract(rows)?.id, "new");
  assert.equal(rows[0].id, "old");
});

test("highest numbered appendix wins for equal dates using natural number order", () => {
  assert.equal(getLatestPriceContract([
    { id: "parent", contractNumber: "999", contractDate: "2026-01-01" },
    { id: "nine", contractNumber: "9", contractDate: "2026-01-01", parentContractId: "parent" },
    { id: "ten", contractNumber: "10", contractDate: "2026-01-01", parentContractId: "parent" },
  ])?.id, "ten");
});

test("newer appendix wins and equal date/number prefers appendix", () => {
  assert.equal(getLatestPriceContract([
    { id: "parent", contractNumber: "100", contractDate: "2026-01-01" },
    { id: "appendix", contractNumber: "1", contractDate: "2026-02-01", parentContractId: "parent" },
  ])?.id, "appendix");
  assert.equal(getLatestPriceContract([
    { id: "parent", contractNumber: "1", contractDate: "2026-01-01" },
    { id: "appendix", contractNumber: "1", contractDate: "2026-01-01", parentContractId: "parent" },
  ])?.id, "appendix");
});

test("empty directory and creation date fallback", () => {
  assert.equal(getLatestPriceContract([]), undefined);
  assert.equal(getLatestPriceContract([
    { id: "old", contractNumber: "2", createdAt: "2026-01-01" },
    { id: "new", contractNumber: "1", createdAt: "2026-02-01" },
  ])?.id, "new");
});

test("missing date and number are safe and preserve date-first selection", () => {
  assert.equal(getLatestPriceContract([
    { id: "dated", contractNumber: "1", contractDate: "2026-01-01", createdAt: "2026-01-01" },
    { id: "undated", contractNumber: null, contractDate: null, createdAt: "2026-02-01" },
  ])?.id, "undated");
  assert.equal(getLatestPriceContract([
    { id: "parent", contractNumber: null, contractDate: "2026-02-01" },
    { id: "appendix", contractNumber: null, contractDate: "2026-02-01", parentContractId: "parent" },
  ])?.id, "appendix");
});

test("only refueling abroad allows a new price without a contract", () => {
  assert.equal(isPriceContractRequired(COUNTERPARTY_TYPE.REFUELING_ABROAD), false);
  for (const type of [COUNTERPARTY_TYPE.WHOLESALE, COUNTERPARTY_TYPE.REFUELING, COUNTERPARTY_TYPE.TRANSPORTATION]) {
    assert.equal(isPriceContractRequired(type), true);
  }
});

test("detects missing contract number and date without rejecting the contract", () => {
  assert.deepEqual(getMissingPriceContractDetails({ contractNumber: null, contractDate: null }), ["номер", "дата"]);
  assert.deepEqual(getMissingPriceContractDetails({ contractNumber: "  ", contractDate: "2026-01-01" }), ["номер"]);
  assert.deepEqual(getMissingPriceContractDetails({ contractNumber: "A-1", contractDate: "" }), ["дата"]);
  assert.deepEqual(getMissingPriceContractDetails({ contractNumber: "A-1", contractDate: new Date("2026-01-01") }), []);
});

test("explicitly marked default contract takes precedence over the latest contract", () => {
  const contracts = [
    { id: "older", contractDate: "2025-01-01", isDefault: true },
    { id: "newer", contractDate: "2026-01-01", isDefault: false },
  ];
  assert.equal(getDefaultPriceContract(contracts)?.id, "older");
});

test("latest contract remains the compatibility fallback without a default", () => {
  const contracts = [
    { id: "older", contractDate: "2025-01-01" },
    { id: "newer", contractDate: "2026-01-01" },
  ];
  assert.equal(getDefaultPriceContract(contracts)?.id, "newer");
});
