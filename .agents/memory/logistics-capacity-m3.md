---
name: Logistics capacity units
description: How logistics vehicle capacity fields relate to cubic meters, tonnes, and confirmed density.
---

The logistics directory's new capacity value is in cubic meters. Keep legacy tonne values intact and do not convert them into cubic meters automatically. The logistics planner converts capacity to tonnes using the density confirmed when a plan is launched.

**Why:** Legacy mass capacity alone does not establish a reliable volume conversion; the previous implicit density and vehicle-specific rating may differ.

**How to apply:** Use the m³ field for new capacity entry and route assignment. If a legacy tonne value exists without an m³ value, ask an operator to enter the confirmed cubic-meter capacity rather than guessing.
