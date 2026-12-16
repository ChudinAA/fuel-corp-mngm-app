---
name: Drizzle distinct-subquery joins
description: A Drizzle query-builder limitation encountered when joining through selected fields of a distinct subquery.
---

Drizzle may treat a selected field from a `selectDistinct(...).as(...)` subquery as a reference to the original table, then reject it as not joined in the outer query.

**Why:** The generated query failed during dashboard plan/fact preview even though the distinct subquery was joined. The warehouse-to-base pair has a database unique index, so joining that table directly preserved aggregation semantics and avoided the invalid column reference.

**How to apply:** If a query references a `selectDistinct` subquery column and Drizzle reports that the original table is missing from the query, prefer a direct join only when a database constraint guarantees the rows cannot multiply. Otherwise use a SQL CTE or another deduplication approach that preserves aggregate correctness.
