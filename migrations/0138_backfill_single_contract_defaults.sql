-- Ensure counterparties with exactly one active contract have a default,
-- including contracts created by 1C sync before the default was assigned.
-- This is a data-only, rerunnable migration.

BEGIN;

WITH active_contracts AS (
  SELECT
    id,
    is_default,
    CASE
      WHEN supplier_id IS NOT NULL THEN 'supplier'
      WHEN buyer_id IS NOT NULL THEN 'buyer'
      WHEN carrier_id IS NOT NULL THEN 'carrier'
      ELSE counterparty_type
    END AS owner_type,
    COALESCE(
      supplier_id::text,
      buyer_id::text,
      carrier_id::text,
      counterparty_id_1c::text
    ) AS owner_id
  FROM public.counterparty_contracts
  WHERE deleted_at IS NULL
    AND (
      num_nonnulls(supplier_id, buyer_id, carrier_id) = 1
      OR (
        num_nonnulls(supplier_id, buyer_id, carrier_id) = 0
        AND counterparty_id_1c IS NOT NULL
        AND counterparty_type IS NOT NULL
      )
    )
),
single_contract_owners AS (
  SELECT owner_type, owner_id, min(id::text)::uuid AS contract_id
  FROM active_contracts
  GROUP BY owner_type, owner_id
  HAVING count(*) = 1
     AND count(*) FILTER (WHERE is_default) = 0
)
UPDATE public.counterparty_contracts AS contract
SET is_default = true
FROM single_contract_owners AS owner
WHERE contract.id = owner.contract_id
  AND contract.is_default = false;

COMMIT;
