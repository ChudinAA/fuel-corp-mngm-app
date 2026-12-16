-- Retire the three legacy system presets from the dashboard template picker.
-- This only deactivates those preset rows; personal dashboards, role templates,
-- custom widgets, and widget definitions remain unchanged.

UPDATE dashboard_templates
SET is_active = false,
    updated_at = now()
WHERE category = 'system'
  AND is_system = true
  AND name IN (
    'Основной дашборд',
    'Финансовая аналитика',
    'Склады и логистика'
  )
  AND is_active = true;
