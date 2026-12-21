---
name: 1C mobile tank warehouse matching
description: Safe handling of 1C mobile_tank links when old refueling-equipment rows already hold the same ID.
---

An incoming 1C `mobile_tank` belongs to a warehouse explicitly marked as a base warehouse (LIK), not to refueling equipment. Do not create or delete equipment rows automatically. If an old equipment row still has the same 1C ID, allow synchronization only after that ID is explicitly linked to a LIK warehouse; otherwise report that a manual link is required. Keep the old equipment row and its history intact.

**Why:** the old synchronization path may have stored mobile tanks as refueling equipment, and moving those records automatically could break transaction history or stock ownership.

**How to apply:** when changing warehouse matching, preserve the cross-type conflict for every unlinked or non-LIK record, while allowing an explicitly linked LIK warehouse to win over a legacy equipment row with the same ID.
