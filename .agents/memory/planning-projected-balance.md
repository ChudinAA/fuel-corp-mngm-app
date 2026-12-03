---
name: Planning projected balance basis
description: How monthly warehouse plan balances stay aligned with current stock while retaining manual anchors.
---

Automatic warehouse plan balances are projections, not durable stock state. Stored `balance_after_tonnes` values are recalculated when a plan entry changes, while actual warehouse balances can change through independent stock movements. A saved automatic balance can therefore become stale even though the current warehouse fact is correct.

**Why:** Production data showed multiple warehouses whose stored plan balance matched an older opening balance after the actual stock had changed. The planning summary and period table both read that stale stored value.

**How to apply:** For planning views, derive automatic balances from the current warehouse balance and the selected, active plan entries at read time. Keep explicit manual balance entries as anchors, and do not write read-time projections back to the database. Apply scenario, period, and soft-delete filters before deriving the chain.
