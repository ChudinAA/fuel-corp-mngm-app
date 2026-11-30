-- Dashboard data repair for the Replit Production SQL Console.
-- Data-only: no CREATE/ALTER/DROP. Publish remains the source of truth for schema changes.
-- Safe to run repeatedly. This script never reads or writes dashboard_configurations.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.widget_definitions') IS NULL
     OR to_regclass('public.dashboard_templates') IS NULL
     OR to_regclass('public.roles') IS NULL THEN
    RAISE EXCEPTION 'Dashboard tables are missing. Publish the application schema before applying this data seed.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'dashboard_templates'
      AND column_name = 'config_version'
  ) THEN
    RAISE EXCEPTION 'dashboard_templates.config_version is missing. Publish the latest schema before applying this data seed.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM dashboard_templates
    WHERE category = 'system'
      AND is_system = true
      AND name IN ('Основной дашборд', 'Финансовая аналитика', 'Склады и логистика')
    GROUP BY name
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate system template names found. Resolve duplicates before applying this data seed.';
  END IF;
END $$;

-- These keys have both a server-side data handler and a client renderer.
-- warehouse_alerts is intentionally excluded: the current server catalog disables it.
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

WITH system_templates(name, description, layout, widgets) AS (
  VALUES
    (
      'Основной дашборд',
      'Базовая конфигурация с ключевыми показателями',
      '[
        {"i":"opt_summary-1","x":0,"y":0,"w":6,"h":3},
        {"i":"refueling_summary-1","x":6,"y":0,"w":6,"h":3},
        {"i":"profit_month-1","x":0,"y":3,"w":4,"h":2},
        {"i":"week_stats-1","x":4,"y":3,"w":8,"h":3},
        {"i":"warehouse_balances-1","x":0,"y":6,"w":6,"h":4},
        {"i":"recent_operations-1","x":6,"y":6,"w":6,"h":4}
      ]'::jsonb,
      '[
        {"id":"opt_summary-1","widgetKey":"opt_summary","x":0,"y":0,"w":6,"h":3,"config":{"range":"month"}},
        {"id":"refueling_summary-1","widgetKey":"refueling_summary","x":6,"y":0,"w":6,"h":3,"config":{"range":"month"}},
        {"id":"profit_month-1","widgetKey":"profit_month","x":0,"y":3,"w":4,"h":2},
        {"id":"week_stats-1","widgetKey":"week_stats","x":4,"y":3,"w":8,"h":3},
        {"id":"warehouse_balances-1","widgetKey":"warehouse_balances","x":0,"y":6,"w":6,"h":4},
        {"id":"recent_operations-1","widgetKey":"recent_operations","x":6,"y":6,"w":6,"h":4}
      ]'::jsonb
    ),
    (
      'Финансовая аналитика',
      'Фокус на финансовых показателях и прибыли',
      '[
        {"i":"opt_summary-1","x":0,"y":0,"w":6,"h":3},
        {"i":"refueling_summary-1","x":6,"y":0,"w":6,"h":3},
        {"i":"profit_month-1","x":0,"y":3,"w":4,"h":2},
        {"i":"week_stats-1","x":4,"y":3,"w":8,"h":3}
      ]'::jsonb,
      '[
        {"id":"opt_summary-1","widgetKey":"opt_summary","x":0,"y":0,"w":6,"h":3,"config":{"range":"month"}},
        {"id":"refueling_summary-1","widgetKey":"refueling_summary","x":6,"y":0,"w":6,"h":3,"config":{"range":"month"}},
        {"id":"profit_month-1","widgetKey":"profit_month","x":0,"y":3,"w":4,"h":2},
        {"id":"week_stats-1","widgetKey":"week_stats","x":4,"y":3,"w":8,"h":3}
      ]'::jsonb
    ),
    (
      'Склады и логистика',
      'Мониторинг складских остатков и последних операций',
      '[
        {"i":"warehouse_balances-1","x":0,"y":0,"w":6,"h":4},
        {"i":"recent_operations-1","x":6,"y":0,"w":6,"h":4}
      ]'::jsonb,
      '[
        {"id":"warehouse_balances-1","widgetKey":"warehouse_balances","x":0,"y":0,"w":6,"h":4},
        {"id":"recent_operations-1","widgetKey":"recent_operations","x":6,"y":0,"w":6,"h":4}
      ]'::jsonb
    )
)
UPDATE dashboard_templates AS target
SET description = seed.description,
    layout = seed.layout,
    widgets = seed.widgets,
    config_version = 2,
    is_active = true,
    is_system = true,
    updated_at = now()
FROM system_templates AS seed
WHERE target.category = 'system'
  AND target.is_system = true
  AND target.name = seed.name;

WITH system_templates(name, description, layout, widgets) AS (
  VALUES
    (
      'Основной дашборд',
      'Базовая конфигурация с ключевыми показателями',
      '[{"i":"opt_summary-1","x":0,"y":0,"w":6,"h":3},{"i":"refueling_summary-1","x":6,"y":0,"w":6,"h":3},{"i":"profit_month-1","x":0,"y":3,"w":4,"h":2},{"i":"week_stats-1","x":4,"y":3,"w":8,"h":3},{"i":"warehouse_balances-1","x":0,"y":6,"w":6,"h":4},{"i":"recent_operations-1","x":6,"y":6,"w":6,"h":4}]'::jsonb,
      '[{"id":"opt_summary-1","widgetKey":"opt_summary","x":0,"y":0,"w":6,"h":3,"config":{"range":"month"}},{"id":"refueling_summary-1","widgetKey":"refueling_summary","x":6,"y":0,"w":6,"h":3,"config":{"range":"month"}},{"id":"profit_month-1","widgetKey":"profit_month","x":0,"y":3,"w":4,"h":2},{"id":"week_stats-1","widgetKey":"week_stats","x":4,"y":3,"w":8,"h":3},{"id":"warehouse_balances-1","widgetKey":"warehouse_balances","x":0,"y":6,"w":6,"h":4},{"id":"recent_operations-1","widgetKey":"recent_operations","x":6,"y":6,"w":6,"h":4}]'::jsonb
    ),
    (
      'Финансовая аналитика',
      'Фокус на финансовых показателях и прибыли',
      '[{"i":"opt_summary-1","x":0,"y":0,"w":6,"h":3},{"i":"refueling_summary-1","x":6,"y":0,"w":6,"h":3},{"i":"profit_month-1","x":0,"y":3,"w":4,"h":2},{"i":"week_stats-1","x":4,"y":3,"w":8,"h":3}]'::jsonb,
      '[{"id":"opt_summary-1","widgetKey":"opt_summary","x":0,"y":0,"w":6,"h":3,"config":{"range":"month"}},{"id":"refueling_summary-1","widgetKey":"refueling_summary","x":6,"y":0,"w":6,"h":3,"config":{"range":"month"}},{"id":"profit_month-1","widgetKey":"profit_month","x":0,"y":3,"w":4,"h":2},{"id":"week_stats-1","widgetKey":"week_stats","x":4,"y":3,"w":8,"h":3}]'::jsonb
    ),
    (
      'Склады и логистика',
      'Мониторинг складских остатков и последних операций',
      '[{"i":"warehouse_balances-1","x":0,"y":0,"w":6,"h":4},{"i":"recent_operations-1","x":6,"y":0,"w":6,"h":4}]'::jsonb,
      '[{"id":"warehouse_balances-1","widgetKey":"warehouse_balances","x":0,"y":0,"w":6,"h":4},{"id":"recent_operations-1","widgetKey":"recent_operations","x":6,"y":0,"w":6,"h":4}]'::jsonb
    )
)
INSERT INTO dashboard_templates (
  name, description, category, role_id, config_version, layout, widgets,
  is_system, is_active, created_at, updated_at, created_by
)
SELECT seed.name, seed.description, 'system', NULL, 2, seed.layout, seed.widgets,
       true, true, now(), now(), NULL
FROM system_templates AS seed
WHERE NOT EXISTS (
  SELECT 1
  FROM dashboard_templates AS existing
  WHERE existing.category = 'system'
    AND existing.is_system = true
    AND existing.name = seed.name
);

-- A role template contains supported built-ins; the API removes anything the
-- current role cannot access. Resolve role IDs at execution time, including
-- organization-specific roles created after the app's built-in role list.
WITH role_payload AS (
  SELECT
    role.id AS role_id,
    '[
      {"i":"opt_summary-1","x":0,"y":0,"w":6,"h":3},
      {"i":"refueling_summary-1","x":6,"y":0,"w":6,"h":3},
      {"i":"profit_month-1","x":0,"y":3,"w":4,"h":2},
      {"i":"week_stats-1","x":4,"y":3,"w":8,"h":3},
      {"i":"warehouse_balances-1","x":0,"y":6,"w":6,"h":4},
      {"i":"recent_operations-1","x":6,"y":6,"w":6,"h":4}
    ]'::jsonb AS layout,
    '[
      {"id":"opt_summary-1","widgetKey":"opt_summary","x":0,"y":0,"w":6,"h":3,"config":{"range":"month"}},
      {"id":"refueling_summary-1","widgetKey":"refueling_summary","x":6,"y":0,"w":6,"h":3,"config":{"range":"month"}},
      {"id":"profit_month-1","widgetKey":"profit_month","x":0,"y":3,"w":4,"h":2},
      {"id":"week_stats-1","widgetKey":"week_stats","x":4,"y":3,"w":8,"h":3},
      {"id":"warehouse_balances-1","widgetKey":"warehouse_balances","x":0,"y":6,"w":6,"h":4},
      {"id":"recent_operations-1","widgetKey":"recent_operations","x":6,"y":6,"w":6,"h":4}
    ]'::jsonb AS widgets
  FROM roles AS role
  WHERE role.deleted_at IS NULL
)
UPDATE dashboard_templates AS target
SET description = 'Начальный набор блоков, отфильтрованный по текущим правам роли',
    layout = role_payload.layout,
    widgets = role_payload.widgets,
    config_version = 2,
    is_active = true,
    is_system = true,
    updated_at = now()
FROM role_payload
WHERE target.category = 'role'
  AND target.is_system = true
  AND target.name = 'Ролевой дашборд по умолчанию'
  AND target.role_id = role_payload.role_id;

WITH role_payload AS (
  SELECT role.id AS role_id
  FROM roles AS role
  WHERE role.deleted_at IS NULL
)
INSERT INTO dashboard_templates (
  name, description, category, role_id, config_version, layout, widgets,
  is_system, is_active, created_at, updated_at, created_by
)
SELECT
  'Ролевой дашборд по умолчанию',
  'Начальный набор блоков, отфильтрованный по текущим правам роли',
  'role',
  role_payload.role_id,
  2,
  '[
    {"i":"opt_summary-1","x":0,"y":0,"w":6,"h":3},
    {"i":"refueling_summary-1","x":6,"y":0,"w":6,"h":3},
    {"i":"profit_month-1","x":0,"y":3,"w":4,"h":2},
    {"i":"week_stats-1","x":4,"y":3,"w":8,"h":3},
    {"i":"warehouse_balances-1","x":0,"y":6,"w":6,"h":4},
    {"i":"recent_operations-1","x":6,"y":6,"w":6,"h":4}
  ]'::jsonb,
  '[
    {"id":"opt_summary-1","widgetKey":"opt_summary","x":0,"y":0,"w":6,"h":3,"config":{"range":"month"}},
    {"id":"refueling_summary-1","widgetKey":"refueling_summary","x":6,"y":0,"w":6,"h":3,"config":{"range":"month"}},
    {"id":"profit_month-1","widgetKey":"profit_month","x":0,"y":3,"w":4,"h":2},
    {"id":"week_stats-1","widgetKey":"week_stats","x":4,"y":3,"w":8,"h":3},
    {"id":"warehouse_balances-1","widgetKey":"warehouse_balances","x":0,"y":6,"w":6,"h":4},
    {"id":"recent_operations-1","widgetKey":"recent_operations","x":6,"y":6,"w":6,"h":4}
  ]'::jsonb,
  true, true, now(), now(), NULL
FROM role_payload
WHERE NOT EXISTS (
  SELECT 1
  FROM dashboard_templates AS existing
  WHERE existing.category = 'role'
    AND existing.is_system = true
    AND existing.name = 'Ролевой дашборд по умолчанию'
    AND existing.role_id = role_payload.role_id
);

COMMIT;

-- Verification: stored widget counts and how many keys now resolve to active definitions.
SELECT
  template.category,
  template.name,
  role.name AS role_name,
  jsonb_array_length(template.widgets) AS stored_widget_count,
  (
    SELECT count(*)
    FROM jsonb_array_elements(template.widgets) AS item(value)
    JOIN widget_definitions AS definition
      ON definition.widget_key = item.value->>'widgetKey'
     AND definition.is_active = true
  ) AS active_definition_count
FROM dashboard_templates AS template
LEFT JOIN roles AS role ON role.id = template.role_id
WHERE template.is_active = true
  AND (template.is_system = true OR template.name = 'Ролевой дашборд по умолчанию')
ORDER BY template.category, role.name NULLS FIRST, template.name;
