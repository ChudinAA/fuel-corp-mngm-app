BEGIN;

ALTER TABLE dashboard_custom_widgets
  ADD COLUMN IF NOT EXISTS shared_role_id uuid
    REFERENCES roles(id) ON DELETE SET NULL;

ALTER TABLE dashboard_custom_widgets
  ADD COLUMN IF NOT EXISTS widget_key_module text;

UPDATE dashboard_custom_widgets
SET widget_key_module = split_part(metric_key, '.', 1)
WHERE widget_key_module IS NULL
  AND split_part(metric_key, '.', 1) IN ('opt', 'refueling', 'warehouse', 'logistics');

ALTER TABLE dashboard_custom_widgets
  ALTER COLUMN widget_key_module SET NOT NULL;

COMMIT;
