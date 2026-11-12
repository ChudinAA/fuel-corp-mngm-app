ALTER TABLE planning_scenarios
  ADD COLUMN IF NOT EXISTS period_from timestamp,
  ADD COLUMN IF NOT EXISTS period_to timestamp;

ALTER TABLE planning_comments
  ADD COLUMN IF NOT EXISTS scenario_id uuid REFERENCES planning_scenarios(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS period_from timestamp,
  ADD COLUMN IF NOT EXISTS period_to timestamp;

CREATE INDEX IF NOT EXISTS planning_scenarios_period_idx
  ON planning_scenarios(period_from, period_to);

CREATE INDEX IF NOT EXISTS planning_comments_scope_idx
  ON planning_comments(entity_type, entity_id, field_key, period_from, period_to, scenario_id);

ALTER TABLE logistics_monthly_syncs
  ADD COLUMN IF NOT EXISTS average_density numeric(5,3) NOT NULL DEFAULT 0.800;

ALTER TABLE logistics_vehicles
  ADD COLUMN IF NOT EXISTS capacity_m3 numeric(15,5);

ALTER TABLE logistics_trailers
  ADD COLUMN IF NOT EXISTS capacity_m3 numeric(15,5);

ALTER TABLE logistics_plan_routes
  ADD COLUMN IF NOT EXISTS cargo_volume_tonnes numeric(18,5);
