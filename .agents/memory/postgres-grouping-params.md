---
name: PostgreSQL date grouping parameters
description: Avoid GROUP BY mismatches when dynamic date_trunc units use separate bound parameters.
---

Use fixed, server-selected SQL literals for `date_trunc` units such as day, week, or month. Repeating a bound unit in the SELECT expression and GROUP BY can produce separate parameter nodes that PostgreSQL does not treat as the same grouping expression, even when the parameter values match.

**Why:** An aggregate query failed because PostgreSQL saw the selected date expression and grouped expression as different expressions when each received its own bound interval parameter.

**How to apply:** When building date buckets dynamically, validate the requested interval against a closed enum and branch to fixed SQL fragments; never interpolate arbitrary client text as SQL.
