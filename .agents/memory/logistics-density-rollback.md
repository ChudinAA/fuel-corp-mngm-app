---
name: Logistics Density Rollback Verification
description: A test observation about persisted auto-route state after density recalculation fails.
---

## Observation
When a test trigger forces `runAutoAssignment` to fail during density confirmation, the endpoint returns an error and does not emit a logistics-plan SSE event. In the same integration setup, however, the previously active auto-routes remained soft-deleted after the failure.

**Why:** Checking only the response and event stream can miss a failed data rollback.

**How to apply:** When investigating density-confirmation failures, assert both that no widget event fires and that the previously active routes are restored.
