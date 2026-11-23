---
name: UI test date fixtures
description: Keeping seeded price records valid for UI forms that default to the current date.
---

Price fixtures used by forms that default to the current date should use a validity window tied to `CURRENT_DATE`, while fixtures for historical pricing behavior should keep explicit test dates.

**Why:** fixed October 2026 windows expired during later runs, causing UI tests to wait for prices that the application correctly filtered out; subsequent flows revealed the same issue in other current-date forms.

**How to apply:** identify whether a form's test sets its date explicitly. Use a current-relative window for default-date flows, and preserve fixed or boundary dates only where the scenario verifies historical pricing or date transitions.
