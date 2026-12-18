---
name: Planning calendar date serialization
description: Preserve selected calendar dates when sending planning month boundaries across time zones.
---

Send planning month boundaries as local `YYYY-MM-DD` calendar strings. Do not serialize local-midnight `Date` values with `toISOString()` for date-only scope checks: positive UTC offsets can shift the first day into the previous month.

**Why:** The server validates planning periods by their calendar dates, while ISO serialization converts local midnight to UTC and can change the date before validation.

**How to apply:** For monthly planning forms and APIs, format each selected date in the user's local calendar and send date-only strings; reserve ISO timestamps for actual instants.
