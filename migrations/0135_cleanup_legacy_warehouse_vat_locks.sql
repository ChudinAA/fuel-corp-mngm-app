-- Migration 0133 inferred a warehouse-level lock from historical receipts.
-- Those assignments predate the current rule and must remain unassigned.
-- Preserve locks established by the current application (version >= 1).
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'warehouses'
      AND column_name = 'vat_rate_lock_version'
  ) THEN
    UPDATE public.warehouses
    SET vat_rate_id = NULL,
        vat_rate = NULL,
        vat_rate_assigned = FALSE
    WHERE vat_rate_lock_version = 0;

    ALTER TABLE public.warehouses
      DROP COLUMN vat_rate_lock_version;
  END IF;
END
$migration$;
