---
name: Onboarding access revisions
description: Why role-based onboarding progress tracks permission revisions in addition to the current permission set.
---

Role-based onboarding progress must be scoped by both the role's current permission set and a monotonic permission revision. Changing permissions away and later restoring the original set should start training for the newly revised access state rather than reviving a previously completed progress record.

**Why:** Permission fingerprints alone repeat when a role returns to an earlier set, which can incorrectly hide onboarding after rights were removed and later restored.

**How to apply:** Increment the revision through the shared role update storage path whenever permissions materially change; include it in the onboarding access signature and keep progress history keyed by that signature.
