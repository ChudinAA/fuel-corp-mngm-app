import test from "node:test";
import assert from "node:assert/strict";
import { vatRateSyncBatchSchema } from "./catalog-sync-contract";

test("accepts 1C VAT rate fields and normalizes a numeric percentage", () => {
  const parsed = vatRateSyncBatchSchema.safeParse({
    items: [{ id_1c: "5101f6e9-d6d3-4ef9-9a37-b02df4fed9dd", name: "НДС 20%", rate: 20 }],
  });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.items[0].rate, "20");
});

test("rejects application-owned default flags and out-of-range rates", () => {
  const id = "5101f6e9-d6d3-4ef9-9a37-b02df4fed9dd";
  assert.equal(vatRateSyncBatchSchema.safeParse({
    items: [{ id_1c: id, name: "НДС", rate: 20, is_default: true }],
  }).success, false);
  assert.equal(vatRateSyncBatchSchema.safeParse({
    items: [{ id_1c: id, name: "НДС", rate: 101 }],
  }).success, false);
});
