ALTER TABLE logistics_monthly_syncs
  ADD COLUMN IF NOT EXISTS density_confirmed_at timestamp,
  ADD COLUMN IF NOT EXISTS density_confirmed_by_id uuid REFERENCES users(id) ON DELETE SET NULL;
