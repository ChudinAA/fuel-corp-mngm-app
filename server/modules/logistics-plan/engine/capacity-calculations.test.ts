import assert from "node:assert/strict";
import test from "node:test";
import { capacityTonnesFromM3 } from "./capacity-calculations";

test("converts cubic-meter capacity to tonnes using confirmed density", () => {
  assert.equal(capacityTonnesFromM3(40, 0.8), 32);
  assert.equal(capacityTonnesFromM3(40, 0.75), 30);
});

test("rejects empty or invalid capacity inputs", () => {
  assert.equal(capacityTonnesFromM3(0, 0.8), 0);
  assert.equal(capacityTonnesFromM3(Number.NaN, 0.8), 0);
  assert.equal(capacityTonnesFromM3(40, 0), 0);
});
