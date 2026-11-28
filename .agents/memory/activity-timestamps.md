---
name: Activity timestamp handling
description: UTC interpretation and local calendar aggregation for platform activity intervals.
---

**Rule:** Activity interval timestamps are stored in PostgreSQL `timestamp without time zone` columns but represent UTC. Parse them as UTC, and convert to a validated IANA timezone only for report boundaries, daily grouping, and display.

**Why:** The activity collector writes UTC ISO timestamps into timezone-naive columns. Parsing those values using the server or browser's implicit local timezone shifts the measured interval and can assign it to the wrong day.

**How to apply:** When changing activity storage or reports, preserve the UTC-naive storage convention and test timezone boundaries, including daylight-saving changes. Converting the columns to `timestamptz` requires a migration that treats existing values as UTC.
