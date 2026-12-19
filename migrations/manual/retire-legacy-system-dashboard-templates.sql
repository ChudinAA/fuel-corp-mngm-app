-- Retire database-backed system and role presets from the dashboard picker.
-- The application now builds modern permission-filtered templates dynamically.
-- Personal dashboard configurations, custom widgets, and widget definitions stay unchanged.

UPDATE dashboard_templates
SET is_active = false,
    updated_at = now()
WHERE category IN ('system', 'role')
  AND is_active = true;
