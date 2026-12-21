-- Separate the 1C warehouse name from the user-facing name and link
-- inventory adjustments to their selected nomenclature.
BEGIN;

ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS web_name text;

UPDATE public.warehouses
SET web_name = name
WHERE web_name IS NULL;

ALTER TABLE public.warehouse_transactions
  ADD COLUMN IF NOT EXISTS nomenclature_id uuid
  REFERENCES public.nomenclature(id);

CREATE INDEX IF NOT EXISTS warehouse_transactions_nomenclature_idx
  ON public.warehouse_transactions (nomenclature_id);

COMMENT ON COLUMN public.warehouses.name IS
  'Name received from 1C; retained as the integration match field.';
COMMENT ON COLUMN public.warehouses.web_name IS
  'User-editable warehouse name displayed in the application.';
COMMENT ON COLUMN public.warehouse_transactions.nomenclature_id IS
  'Optional nomenclature selected when an inventory transaction was entered.';

COMMIT;

-- Verification: all existing warehouse rows received a display name.
SELECT count(*) AS warehouses_missing_web_name
FROM public.warehouses
WHERE web_name IS NULL;
