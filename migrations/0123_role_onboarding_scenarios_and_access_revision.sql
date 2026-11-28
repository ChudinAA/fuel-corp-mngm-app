BEGIN;

ALTER TABLE roles
  ADD COLUMN IF NOT EXISTS permissions_revision integer NOT NULL DEFAULT 1;

ALTER TABLE onboarding_progress
  ADD COLUMN IF NOT EXISTS access_signature text NOT NULL DEFAULT 'legacy';

ALTER TABLE onboarding_progress
  DROP CONSTRAINT IF EXISTS onboarding_progress_pk;

ALTER TABLE onboarding_progress
  ADD CONSTRAINT onboarding_progress_pk
  PRIMARY KEY (user_id, tour_key, version, access_signature);

CREATE TABLE IF NOT EXISTS onboarding_scenarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id uuid NOT NULL UNIQUE REFERENCES roles(id) ON DELETE CASCADE,
  title text NOT NULL,
  intro text NOT NULL,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamp NOT NULL DEFAULT now()
);

COMMIT;
