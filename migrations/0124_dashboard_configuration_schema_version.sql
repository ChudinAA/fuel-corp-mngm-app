BEGIN;

ALTER TABLE dashboard_configurations
  ADD COLUMN IF NOT EXISTS config_version integer NOT NULL DEFAULT 1;

COMMIT;
