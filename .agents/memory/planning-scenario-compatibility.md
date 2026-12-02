---
name: Planning scenario compatibility
description: Compatibility constraints for legacy planning records and shared warehouse annotations.
---

Do not redistribute historical planning rows with no scenario into alternative scenarios without a verifiable source linking them.

**Why:** The user explicitly required preserving the current model and main-scenario behavior instead of guessing ownership of old records.

**How to apply:** Treat missing scenario ownership as the main scenario; keep warehouse actuals and shared reference data outside scenario-specific changes.

Main-scenario warehouse supply tags remain warehouse-wide annotations rather than monthly quantities. Do not silently assign a month to historical tags.

**Why:** Preserving the existing data model means those annotations have no reliable month of ownership; assigning one would invent historical context. Alternative scenarios can provide their own month through the scenario itself.

**How to apply:** Keep tag isolation by scenario, distinguish shared annotations from monthly plan quantities, and require an explicit product decision before introducing monthly ownership for main-scenario tags.
