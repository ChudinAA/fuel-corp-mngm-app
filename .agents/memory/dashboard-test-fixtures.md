---
name: Dashboard test fixtures
description: Baseline widget metadata needed by isolated dashboard tests.
---

Dashboard integration tests use an isolated database whose current schema does not imply that historical widget-catalog seed migrations have run. A dashboard UI test that expects an addable built-in widget must explicitly seed its widget definition and permissions, and should leave at least one seeded widget out of the starting dashboard. Warehouse transaction fixtures used in monthly stock economics must also provide authoritative tonne cost values.

**Why:** The test database can have the latest tables while lacking the catalog rows that a long-lived app database accumulated through earlier migrations. Monthly stock economics rejects snapshots whose transactions have no saved tonne-based cost.

**How to apply:** When a dashboard flow depends on the widget catalog, seed the exact catalog records in that test's fixture and verify one remains available after default dashboard widgets are loaded. For stock history fixtures, populate `average_cost_after_per_tonne` on every transaction that can become the latest balance before a requested month. Keep plan/fact-only activity out of shared warehouse transaction fixtures when later assertions use that warehouse's monthly stock snapshot.
