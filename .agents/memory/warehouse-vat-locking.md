---
name: Warehouse VAT lock rollout
description: Rules for treating pre-rollout warehouse VAT assignments and choosing a rate on the first internal transfer.
---

Treat all warehouse VAT assignments created before the lock rollout as unassigned, even when the warehouse has historical receipt records. A warehouse's first new inbound movement establishes its lock from that movement's VAT identity. A first internal transfer from an unlocked source uses the latest identifiable historical inbound rate, ordered by transaction date and then creation time; this chosen rate becomes the new lock.

**Why:** The user clarified that no warehouse had a valid fixed rate before this rollout, and chose the latest historical rate for the first transfer from a warehouse with conflicting history.

**How to apply:** Keep old history out of the destination's first-inbound validation. Use the lock-version marker to distinguish newly established locks from old inferred values. When initializing an unlocked source during an internal transfer, use the most recent resolvable inbound identity.
