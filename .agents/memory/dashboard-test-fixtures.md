---
name: Dashboard test fixtures
description: Baseline widget metadata needed by isolated dashboard tests.
---

Dashboard integration tests use an isolated database whose current schema does not imply that historical widget-catalog seed migrations have run. A dashboard UI test that expects an addable built-in widget must explicitly seed its widget definition and permissions, and should leave at least one seeded widget out of the starting dashboard.

**Why:** The test database can have the latest tables while lacking the catalog rows that a long-lived app database accumulated through earlier migrations.

**How to apply:** When a dashboard flow depends on the widget catalog, seed the exact catalog records in that test's fixture and verify one remains available after default dashboard widgets are loaded.
