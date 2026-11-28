BEGIN;

CREATE TABLE IF NOT EXISTS user_activity_intervals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  started_at timestamp NOT NULL,
  last_heartbeat_at timestamp NOT NULL,
  ended_at timestamp,
  end_reason text CHECK (end_reason IS NULL OR end_reason IN ('idle_timeout', 'client_closed')),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_activity_user_started_idx
  ON user_activity_intervals (user_id, started_at);

CREATE INDEX IF NOT EXISTS user_activity_open_client_idx
  ON user_activity_intervals (user_id, client_id, ended_at);

COMMIT;
