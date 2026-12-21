ALTER TABLE public.opt
  ADD COLUMN IF NOT EXISTS integration_1c_status text,
  ADD COLUMN IF NOT EXISTS integration_1c_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS document_1c_number text,
  ADD COLUMN IF NOT EXISTS document_1c_date date;

ALTER TABLE public.aircraft_refueling
  ADD COLUMN IF NOT EXISTS integration_1c_status text,
  ADD COLUMN IF NOT EXISTS integration_1c_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS document_1c_number text,
  ADD COLUMN IF NOT EXISTS document_1c_date date;

ALTER TABLE public.refueling_abroad
  ADD COLUMN IF NOT EXISTS integration_1c_status text,
  ADD COLUMN IF NOT EXISTS integration_1c_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS document_1c_number text,
  ADD COLUMN IF NOT EXISTS document_1c_date date;

DO $$
DECLARE
  table_name text;
  constraint_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['opt', 'aircraft_refueling', 'refueling_abroad']
  LOOP
    constraint_name := table_name || '_integration_1c_status_check';
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = constraint_name
        AND conrelid = format('public.%I', table_name)::regclass
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (integration_1c_status IS NULL OR integration_1c_status IN (''exported'', ''posted''))',
        table_name, constraint_name
      );
    END IF;
  END LOOP;
END $$;
