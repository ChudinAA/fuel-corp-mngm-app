BEGIN;

ALTER TABLE warehouses
  ADD COLUMN IF NOT EXISTS id_1c uuid,
  ADD COLUMN IF NOT EXISTS integration_status text,
  ADD COLUMN IF NOT EXISTS warehouse_type text,
  ADD COLUMN IF NOT EXISTS responsible_person_name text,
  ADD COLUMN IF NOT EXISTS responsible_person_position text,
  ADD COLUMN IF NOT EXISTS supplier_1c_conflict_id uuid;

ALTER TABLE equipments
  ADD COLUMN IF NOT EXISTS id_1c uuid,
  ADD COLUMN IF NOT EXISTS integration_status text;

CREATE UNIQUE INDEX IF NOT EXISTS warehouses_id_1c_unique
  ON warehouses (id_1c) WHERE id_1c IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS equipments_id_1c_unique
  ON equipments (id_1c) WHERE id_1c IS NOT NULL;

COMMIT;
