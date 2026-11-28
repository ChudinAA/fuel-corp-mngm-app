BEGIN;

CREATE TABLE IF NOT EXISTS assistant_request_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id),
  model text NOT NULL,
  tool_name text,
  report_module text,
  range_start date,
  range_end date,
  status text NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
  duration_ms integer,
  error_code text,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assistant_request_logs_user_created_idx
  ON assistant_request_logs (user_id, created_at);
CREATE INDEX IF NOT EXISTS assistant_request_logs_status_created_idx
  ON assistant_request_logs (status, created_at);

COMMIT;
