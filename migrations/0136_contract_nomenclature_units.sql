-- Contract defaults, contract-specific nomenclature, and 1C unit snapshots.
-- This migration is additive and safe to paste into the production SQL console.
-- Existing prices, deals, supplier basis prices, and historical nomenclature are
-- deliberately left unchanged.

BEGIN;

ALTER TABLE public.counterparty_contracts
  ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.contract_nomenclature (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.counterparty_contracts(id) ON DELETE CASCADE,
  nomenclature_id uuid NOT NULL REFERENCES public.nomenclature(id),
  product_type text NOT NULL CHECK (product_type IN ('kerosene', 'pvkj', 'service')),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamp DEFAULT now(),
  updated_at timestamp,
  created_by_id uuid REFERENCES public.users(id),
  updated_by_id uuid REFERENCES public.users(id),
  CONSTRAINT contract_nomenclature_contract_item_unique
    UNIQUE (contract_id, product_type, nomenclature_id)
);

CREATE INDEX IF NOT EXISTS contract_nomenclature_contract_idx
  ON public.contract_nomenclature (contract_id, product_type);
CREATE UNIQUE INDEX IF NOT EXISTS contract_nomenclature_one_default_per_type_idx
  ON public.contract_nomenclature (contract_id, product_type)
  WHERE is_default = true;

CREATE UNIQUE INDEX IF NOT EXISTS counterparty_contracts_one_default_supplier_idx
  ON public.counterparty_contracts (supplier_id)
  WHERE is_default = true AND deleted_at IS NULL AND supplier_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS counterparty_contracts_one_default_buyer_idx
  ON public.counterparty_contracts (buyer_id)
  WHERE is_default = true AND deleted_at IS NULL AND buyer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS counterparty_contracts_one_default_carrier_idx
  ON public.counterparty_contracts (carrier_id)
  WHERE is_default = true AND deleted_at IS NULL AND carrier_id IS NOT NULL;

-- Assign only when the local counterparty has exactly one active contract or
-- appendix. Ambiguous counterparties remain untouched for an explicit choice.
WITH contract_counts AS (
  SELECT supplier_id, buyer_id, carrier_id, count(*) AS active_count,
         min(id::text)::uuid AS only_contract_id
  FROM public.counterparty_contracts
  WHERE deleted_at IS NULL
    AND num_nonnulls(supplier_id, buyer_id, carrier_id) = 1
  GROUP BY supplier_id, buyer_id, carrier_id
)
UPDATE public.counterparty_contracts AS contract
SET is_default = true
FROM contract_counts AS counts
WHERE counts.active_count = 1
  AND contract.id = counts.only_contract_id
  AND contract.is_default = false;

ALTER TABLE public.prices
  ADD COLUMN IF NOT EXISTS price_unit text DEFAULT 'tonne';

ALTER TABLE public.opt
  ADD COLUMN IF NOT EXISTS nomenclature_unit_code text,
  ADD COLUMN IF NOT EXISTS nomenclature_quantity numeric(22, 6);
ALTER TABLE public.aircraft_refueling
  ADD COLUMN IF NOT EXISTS nomenclature_unit_code text,
  ADD COLUMN IF NOT EXISTS nomenclature_quantity numeric(22, 6);
ALTER TABLE public.refueling_abroad
  ADD COLUMN IF NOT EXISTS nomenclature_unit_code text,
  ADD COLUMN IF NOT EXISTS nomenclature_quantity numeric(22, 6);

COMMIT;

-- Verification: only sole-contract counterparties were backfilled.
SELECT
  count(*) FILTER (WHERE is_default) AS default_contracts,
  count(*) FILTER (WHERE NOT is_default) AS contracts_without_default
FROM public.counterparty_contracts
WHERE deleted_at IS NULL;
