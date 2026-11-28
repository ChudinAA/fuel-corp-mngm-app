BEGIN;

ALTER TABLE dashboard_configurations
  ALTER COLUMN config_version SET DEFAULT 2;

UPDATE dashboard_configurations
SET config_version = 2
WHERE config_version < 2;

ALTER TABLE dashboard_templates
  ADD COLUMN IF NOT EXISTS config_version integer NOT NULL DEFAULT 2;

ALTER TABLE dashboard_templates
  ALTER COLUMN config_version SET DEFAULT 2;

UPDATE widget_definitions
SET config_schema = '{
  "range": {"type": "enum", "values": ["week", "month", "quarter", "custom"]},
  "from": {"type": "date", "requiredWith": "to"},
  "to": {"type": "date", "requiredWith": "from"},
  "basisId": {"type": "uuid", "optional": true}
}'::jsonb,
updated_at = now()
WHERE widget_key IN ('opt_summary', 'refueling_summary');

COMMIT;
