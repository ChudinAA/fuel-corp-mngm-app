BEGIN;

ALTER TABLE plan_entries
  ADD COLUMN IF NOT EXISTS product_type text;

UPDATE plan_entries
SET product_type = 'kerosene';

ALTER TABLE plan_entries
  ALTER COLUMN product_type SET DEFAULT 'kerosene',
  ALTER COLUMN product_type SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'plan_entries_product_type_kerosene_check'
      AND conrelid = 'plan_entries'::regclass
  ) THEN
    ALTER TABLE plan_entries
      ADD CONSTRAINT plan_entries_product_type_kerosene_check
      CHECK (product_type = 'kerosene');
  END IF;
END $$;

COMMIT;
