import assert from "node:assert/strict";
import test from "node:test";
import {
  getUserPersistedStateKey,
  readPersistedState,
  writePersistedState,
} from "./use-user-persisted-state";

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function createMemoryStorage(): {
  storage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  };
}

test("saved state is isolated by user and area", () => {
  const keyA = getUserPersistedStateKey("user/a", "planning-page");
  const keyB = getUserPersistedStateKey("user-b", "planning-page");
  const { storage } = createMemoryStorage();

  writePersistedState(keyA, "2026-12", storage);

  assert.notEqual(keyA, keyB);
  assert.equal(readPersistedState(keyA, "fallback", isString, storage), "2026-12");
  assert.equal(readPersistedState(keyB, "fallback", isString, storage), "fallback");
});

test("invalid or malformed saved values fall back safely", () => {
  const { storage, values } = createMemoryStorage();
  values.set("bad-json", "{");
  values.set("wrong-type", JSON.stringify({ month: "2026-12" }));

  assert.equal(readPersistedState("bad-json", "default", isString, storage), "default");
  assert.equal(readPersistedState("wrong-type", "default", isString, storage), "default");
});
