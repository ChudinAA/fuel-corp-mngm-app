BEGIN;

CREATE TABLE IF NOT EXISTS onboarding_progress (
  user_id uuid NOT NULL REFERENCES users(id),
  tour_key text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  status text NOT NULL CHECK (status IN ('in_progress', 'completed', 'skipped')),
  current_step_id text,
  started_at timestamp,
  completed_at timestamp,
  skipped_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT onboarding_progress_pk PRIMARY KEY (user_id, tour_key, version)
);

CREATE INDEX IF NOT EXISTS onboarding_progress_user_updated_idx
  ON onboarding_progress (user_id, updated_at);

COMMIT;
