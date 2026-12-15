---
name: Planning execution by airport
description: How monthly plan entries and warehouse actuals are matched for airport-level plan/fact reporting.
---

Monthly planning entries have an explicit basis ID, while actual inventory transactions belong to a warehouse and do not carry a basis ID. Airport-level actuals therefore follow the warehouse-to-base links.

**Why:** This preserves the current monthly planning model instead of guessing a transaction-level basis that is not stored.

**How to apply:** If a warehouse is linked to multiple bases, its actual consumption appears under each linked base. Do not sum those base rows as a unique total unless an explicit allocation rule is introduced.
