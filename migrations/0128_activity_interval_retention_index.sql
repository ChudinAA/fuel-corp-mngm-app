BEGIN;

CREATE INDEX IF NOT EXISTS user_activity_ended_at_retention_idx
  ON user_activity_intervals (ended_at);

INSERT INTO app_settings (key, value)
VALUES ('activity_retention_policy', '{"retentionDays":90,"enabled":false}')
ON CONFLICT (key) DO NOTHING;

COMMIT;
