BEGIN;

ALTER TABLE units_of_measure
  ADD COLUMN IF NOT EXISTS international_code text;

DO $$
BEGIN
  IF EXISTS (
    SELECT upper(btrim(international_code))
    FROM units_of_measure
    WHERE international_code IS NOT NULL
    GROUP BY upper(btrim(international_code))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Migration stopped: duplicate international unit codes must be resolved before retrying.';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS units_of_measure_international_code_unique
  ON units_of_measure (upper(btrim(international_code)))
  WHERE international_code IS NOT NULL;

COMMIT;
