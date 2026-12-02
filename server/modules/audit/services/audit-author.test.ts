import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveAuditAuthor, SYSTEM_AUDIT_USER_NAME } from "./audit-author";

test("keeps the supplied user name and ID without looking up the user", async () => {
  let lookupCalled = false;
  const context = await resolveAuditAuthor(
    { userId: "user-1", userName: "  Ada Lovelace  " },
    async () => {
      lookupCalled = true;
      return null;
    },
  );

  assert.equal(context.userId, "user-1");
  assert.equal(context.userName, "Ada Lovelace");
  assert.equal(lookupCalled, false);
});

test("resolves a missing user name from the author ID", async () => {
  const context = await resolveAuditAuthor(
    { userId: "user-2" },
    async (userId) => {
      assert.equal(userId, "user-2");
      return { firstName: "Grace", lastName: "Hopper", email: "grace@example.test" };
    },
  );

  assert.equal(context.userId, "user-2");
  assert.equal(context.userName, "Grace Hopper");
  assert.equal(context.userEmail, "grace@example.test");
});

test("labels context-free automated audit entries as the system", async () => {
  const context = await resolveAuditAuthor(undefined, async () => {
    assert.fail("system audit entries must not trigger a user lookup");
  });

  assert.equal(context.userName, SYSTEM_AUDIT_USER_NAME);
  assert.equal(context.userId, undefined);
});

test("uses an explicit user-ID label when the user lookup cannot resolve a name", async () => {
  const context = await resolveAuditAuthor(
    { userId: "missing-user" },
    async () => {
      throw new Error("temporary lookup failure");
    },
  );

  assert.equal(context.userName, "Пользователь (missing-user)");
});
