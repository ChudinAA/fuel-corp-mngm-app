---
name: Drizzle PostgreSQL foreign-key name truncation
description: Diagnose recurring Drizzle schema diffs caused by PostgreSQL's identifier limit.
---

When `drizzle-kit push --strict --verbose` proposes only dropping and recreating foreign keys whose generated names exceed PostgreSQL's 63-byte identifier limit, inspect the actual `pg_constraint` names and definitions before forcing the change. PostgreSQL truncates long names, so a forced recreation can leave the same diff on the next push even when the relationships and delete behavior match.

**Why:** A development schema comparison proposed 18 foreign-key replacements. The existing constraints were validated and semantically identical, but recreating them did not remove the diff because PostgreSQL truncated the generated names again.

**How to apply:** Confirm there are no missing tables or columns and compare each current `pg_get_constraintdef` with the proposed definition. Avoid repeated `--force` runs for name-only diffs; if an exact clean diff is needed, use stable explicit names shorter than PostgreSQL's limit.
