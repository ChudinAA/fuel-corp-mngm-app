import assert from "node:assert/strict";
import test from "node:test";
import { insertPlanEntrySchema } from "./planning";

test("plan entries accept kerosene and reject PVKJ", () => {
  const productTypeSchema = insertPlanEntrySchema.shape.productType;

  assert.equal(productTypeSchema.safeParse(undefined).success, true);
  assert.equal(productTypeSchema.safeParse("kerosene").success, true);
  assert.equal(productTypeSchema.safeParse("pvkj").success, false);
});
