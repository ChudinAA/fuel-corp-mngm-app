---
name: Shared dashboard widgets
description: Rules for publishing custom dashboard widgets to roles while retaining each viewer's personal dashboard.
---

Keep custom-widget identity stable when its metric changes, and store role publication separately from dashboard configurations. Resolve visibility for each viewer's current role and permissions on every request. Revoking publication should hide the widget in filtered responses without deleting or rewriting the viewer's saved configuration.

**Why:** Shared widgets can appear in several individually configured dashboards. Replacing widget keys or copying templates into user dashboards can overwrite layout and filter preferences, while stale visibility can expose metrics after role changes.

**How to apply:** When changing shared-widget metadata, preserve the stable widget key and each instance's config/layout. Gate widget catalogs, templates, and data routes by the viewer's current role and metric permissions; keep publication reversible.
