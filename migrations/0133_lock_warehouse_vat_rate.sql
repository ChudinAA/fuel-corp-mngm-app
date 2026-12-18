ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(8, 4),
  ADD COLUMN IF NOT EXISTS vat_rate_assigned BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill a fixed rate only when all recorded inbound stock agrees.
WITH inbound_rates AS (
  SELECT
    warehouse_id,
    COUNT(DISTINCT COALESCE(vat_rate_id::text, 'no-id') || ':' || COALESCE(vat_rate::text, 'no-rate')) AS rate_count,
    COUNT(*) FILTER (
      WHERE vat_rate_id IS NULL
        AND vat_rate IS NULL
        AND COALESCE(vat_per_tonne, 0)::numeric > 0
    ) AS unresolved_vat_count,
    MIN(vat_rate_id::text)::uuid AS vat_rate_id,
    MIN(vat_rate::numeric) AS vat_rate
  FROM public.warehouse_transactions
  WHERE deleted_at IS NULL
    AND transaction_type IN ('receipt', 'transfer_in')
    AND quantity_tonnes::numeric > 0
  GROUP BY warehouse_id
)
UPDATE public.warehouses AS warehouse
SET vat_rate_id = inbound_rates.vat_rate_id,
    vat_rate = inbound_rates.vat_rate,
    vat_rate_assigned = TRUE
FROM inbound_rates
WHERE warehouse.id = inbound_rates.warehouse_id
  AND inbound_rates.rate_count = 1
  AND inbound_rates.unresolved_vat_count = 0;
