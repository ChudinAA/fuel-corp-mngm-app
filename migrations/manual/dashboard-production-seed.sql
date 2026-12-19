-- Dashboard data repair for the Replit Production SQL Console.
-- Data-only: no CREATE/ALTER/DROP. Publish remains the source of truth for schema changes.
-- Safe to run repeatedly. This script never reads or writes dashboard_configurations.
-- Legacy widget definitions stay active for existing personal dashboards; system and role
-- templates are generated from the current metric catalog and are not stored in the database.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.widget_definitions') IS NULL
     OR to_regclass('public.dashboard_templates') IS NULL THEN
    RAISE EXCEPTION 'Dashboard tables are missing. Publish the application schema before applying this data seed.';
  END IF;
END $$;

-- Keep the old renderers available for personal dashboards that already use them.
-- The application no longer offers these definitions when adding widgets.
INSERT INTO widget_definitions (
  widget_key, name, description, category, default_width, default_height,
  min_width, min_height, required_permissions, config_schema, is_active, updated_at
) VALUES
  ('opt_stats', 'Оптовые сделки сегодня', 'Количество оптовых сделок за текущий день', 'statistics', 3, 2, 2, 2, '["opt.view"]'::jsonb, '{}'::jsonb, true, now()),
  ('refueling_stats', 'Заправки ВС сегодня', 'Количество заправок воздушных судов за день', 'statistics', 3, 2, 2, 2, '["refueling.view"]'::jsonb, '{}'::jsonb, true, now()),
  ('profit_month', 'Прибыль за месяц', 'Общая прибыль за текущий месяц', 'finance', 3, 2, 2, 2, '["opt.view","refueling.view"]'::jsonb, '{}'::jsonb, true, now()),
  ('recent_operations', 'Последние операции', 'Недавние сделки и перемещения', 'operations', 6, 4, 4, 3, '["opt.view","refueling.view","movement.view"]'::jsonb, '{}'::jsonb, true, now()),
  ('warehouse_balances', 'Балансы складов', 'Текущее состояние складов', 'warehouses', 6, 4, 4, 3, '["warehouses.view"]'::jsonb, '{}'::jsonb, true, now()),
  ('week_stats', 'Статистика за неделю', 'Показатели за последние 7 дней', 'analytics', 6, 3, 4, 2, '["opt.view","refueling.view"]'::jsonb, '{}'::jsonb, true, now()),
  ('opt_summary', 'Сводка по ОПТ', 'Выручка, прибыль, объём и маржа за выбранный период', 'analytics', 4, 3, 3, 2, '["opt.view"]'::jsonb, '{"range":{"type":"enum","values":["week","month","quarter","custom"]},"from":{"type":"date","requiredWith":"to"},"to":{"type":"date","requiredWith":"from"},"basisId":{"type":"uuid","optional":true}}'::jsonb, true, now()),
  ('refueling_summary', 'Сводка по заправкам', 'Выручка, прибыль, объём и маржа за выбранный период', 'analytics', 4, 3, 3, 2, '["refueling.view"]'::jsonb, '{"range":{"type":"enum","values":["week","month","quarter","custom"]},"from":{"type":"date","requiredWith":"to"},"to":{"type":"date","requiredWith":"from"},"basisId":{"type":"uuid","optional":true}}'::jsonb, true, now())
ON CONFLICT (widget_key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  default_width = EXCLUDED.default_width,
  default_height = EXCLUDED.default_height,
  min_width = EXCLUDED.min_width,
  min_height = EXCLUDED.min_height,
  required_permissions = EXCLUDED.required_permissions,
  config_schema = EXCLUDED.config_schema,
  is_active = true,
  updated_at = now();

UPDATE widget_definitions
SET is_active = false, updated_at = now()
WHERE widget_key IN ('warehouse_alerts', 'test_w_0');

-- Archive old database-backed presets without deleting rows or changing personal layouts.
UPDATE dashboard_templates
SET is_active = false, updated_at = now()
WHERE category IN ('system', 'role')
  AND is_active = true;

COMMIT;

-- Verification: active database-backed system and role templates should be zero.
SELECT
  category,
  count(*) FILTER (WHERE is_active = true) AS active_legacy_template_count
FROM dashboard_templates
WHERE category IN ('system', 'role')
GROUP BY category
ORDER BY category;
