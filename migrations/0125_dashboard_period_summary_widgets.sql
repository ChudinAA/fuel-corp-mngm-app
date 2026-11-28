BEGIN;

INSERT INTO widget_definitions (
  widget_key, name, description, category, default_width, default_height,
  min_width, min_height, required_permissions, config_schema, is_active, updated_at
) VALUES
  (
    'opt_summary', 'Сводка по ОПТ', 'Выручка, прибыль, объём и маржа за выбранный период',
    'analytics', 4, 3, 3, 2, '["opt.view"]'::jsonb,
    '{"range":{"type":"enum","values":["week","month","quarter"]}}'::jsonb, true, now()
  ),
  (
    'refueling_summary', 'Сводка по заправкам', 'Выручка, прибыль, объём и маржа за выбранный период',
    'analytics', 4, 3, 3, 2, '["refueling.view"]'::jsonb,
    '{"range":{"type":"enum","values":["week","month","quarter"]}}'::jsonb, true, now()
  )
ON CONFLICT (widget_key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  required_permissions = EXCLUDED.required_permissions,
  config_schema = EXCLUDED.config_schema,
  is_active = true,
  updated_at = now();

COMMIT;
