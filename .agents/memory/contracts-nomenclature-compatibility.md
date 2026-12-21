---
name: Contracts and nomenclature compatibility
description: Why contracts use concrete party foreign keys and historical nomenclature is not inferred from defaults
---

Keep one contracts directory with concrete supplier, buyer and carrier foreign keys, exactly one owner per record. Appendices belong to a main contract of the same party.

**Why:** counterparties live in separate tables; an unchecked counterparty ID plus a type would lose database referential integrity.

**How to apply:** new counterparty categories require an explicit extension of the ownership constraint and validation, not arbitrary polymorphic IDs.

For 1C-linked contracts, resolve the external owner by `(counterparty_type, counterparty_id_1c)` and preserve the existing concrete local owner FK. Non-admin users may CRUD only records without `id_1c`; only the integration API may set external IDs/statuses.

**Why:** 1C is authoritative for linked master records, while the application still relies on concrete local FKs for contracts and transactions.

**How to apply:** keep linked-record checks server-side across every create/update/delete path, and do not replace existing owner FKs with a polymorphic external reference.

For a shared 1C counterparty group, keep one contract row with one concrete owner FK. Resolve access and presentation through the shared mapping, and allow a different local member only when it belongs to the same group and entity type.

**Why:** one external contract belongs to one 1C counterparty; cloning it for each local alias creates duplicate choices, while dropping the concrete FK weakens referential integrity.

**How to apply:** expand contract lookups and owner checks through the existing mapping for the same party type. Keep unlinked and single-linked counterparties on exact-ID matching.

Do not automatically assign the default nomenclature item to historical prices or deals. Preserve legacy text contract information until the user explicitly maps a record to a directory entry.

**Why:** a default is a preference for new input, not evidence of which nomenclature was used historically. Guessing would silently relabel business records.

**How to apply:** a selected nomenclature must match prices strictly. A legacy record with no selection uses only legacy prices without nomenclature; never mix the two sets. Apply migrations additively and retain legacy columns until an explicit data migration is approved.

For new deals, keep existing tonne-based economics authoritative and store the selected nomenclature unit and its corresponding quantity separately. Convert tonnes to kilograms only in that snapshot when the nomenclature is KGM; keep LTR and PCE quantities in their own units.

**Why:** downstream 1C transfer needs the nomenclature's accounting unit, but changing the current deal economics would alter established margins and totals.

**How to apply:** calculate and display using existing deal rules, persist the unit snapshot alongside the deal, and never backfill historical rows from current defaults.

## Product terminology and conversions

Тип продукта means Керосин/ПВКЖ/Услуга and controls application defaults and price matching. Вид номенклатуры is a separate integration-only structure, not a product type. Unit conversion links one unit to another, e.g. 1 т = 1000 кг, never a unit to a nomenclature item.

**Why:** the user explicitly corrected the original conflation of these business concepts.

**How to apply:** hide integration IDs and technical codes. The user subsequently requested a visible, editable nomenclature-kind directory and kind selection (defaults «Товар»/«Услуга»); these are descriptive metadata only. Do not derive business behavior from integration kind codes.

## Directory interaction requirements

For contracts and nomenclature, use the application's state-preserving minimizable create/edit dialogs and per-row three-dot action menus, not inline CRUD forms. Nomenclature selection belongs immediately next to/after product selection in trade/price forms.

**Why:** the user requested consistency with established application mechanics and compact product-related grouping.

**How to apply:** preserve unsaved input while minimizing; allow direct autosaving of the default toggle by product type, with permission checks and visible error handling.

## Contract context in transaction forms

Price dropdowns display only amounts and units; show the selected price's contract compactly below the field. Show a delivery tariff's contract below the carrier, using the exact tariff selected by route calculation rather than a carrier-only lookup.

**Why:** the user requested uncluttered price choices and aligned controls; a carrier can have multiple contracts and route tariffs.

**How to apply:** reserve helper-line height even without contract text so selecting a contract does not shift neighboring fields. Preserve existing tariffs and historical movements with missing catalog links rather than guessing their identity.

For a new price, choose the linked counterparty's explicitly marked default contract; keep the latest contract/appendix fallback by contract date only for counterparties without a default. Compare appendix numbers naturally (10 after 9), prefer an appendix when dates tie, and preserve manual choices until the counterparty changes. Refueling-abroad prices may have no contract; other new price types require one.

**Why:** an explicit default is the user's choice and must override chronology; the legacy fallback keeps old counterparties usable, and international refueling prices may legitimately exist without a contract.

**How to apply:** never infer a contract for historical prices or replace a manual choice during background refresh. Validate contract ownership consistently in UI and API. Align price controls by their actual control heights; a fixed hint height alone does not align fallback calculated fields and adjacent add buttons.
