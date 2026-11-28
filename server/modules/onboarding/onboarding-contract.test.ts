import assert from "node:assert/strict";
import test from "node:test";
import { onboardingProgressInputSchema } from "./onboarding-contract";

test("onboarding progress accepts only explicit states and fields", () => {
  assert.equal(onboardingProgressInputSchema.safeParse({
    tourKey: "role-platform-basics",
    version: 1,
    accessSignature: "0123456789abcdef",
    status: "in_progress",
    currentStepId: "section-reports",
  }).success, true);

  assert.equal(onboardingProgressInputSchema.safeParse({
    tourKey: "role-platform-basics",
    version: 1,
    accessSignature: "0123456789abcdef",
    status: "in_progress",
    currentStepId: "section-reports",
    userId: "other-user",
  }).success, false);
  assert.equal(onboardingProgressInputSchema.safeParse({
    tourKey: "role-platform-basics",
    version: 1,
    accessSignature: "0123456789abcdef",
    status: "running",
    currentStepId: "section-reports",
  }).success, false);
});
