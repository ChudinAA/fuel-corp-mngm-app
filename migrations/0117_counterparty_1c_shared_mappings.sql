BEGIN;

CREATE TABLE IF NOT EXISTS counterparty_1c_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('supplier', 'customer', 'carrier')),
  id_1c text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  created_by_id uuid
);

CREATE UNIQUE INDEX IF NOT EXISTS counterparty_1c_mappings_entity_id_1c_unique
  ON counterparty_1c_mappings (entity_type, id_1c);

ALTER TABLE suppliers
  ADD COLUMN IF NOT EXISTS integration_mapping_id uuid
  REFERENCES counterparty_1c_mappings(id) ON DELETE RESTRICT;
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS integration_mapping_id uuid
  REFERENCES counterparty_1c_mappings(id) ON DELETE RESTRICT;
ALTER TABLE logistics_carriers
  ADD COLUMN IF NOT EXISTS integration_mapping_id uuid
  REFERENCES counterparty_1c_mappings(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS suppliers_integration_mapping_idx
  ON suppliers (integration_mapping_id);
CREATE INDEX IF NOT EXISTS customers_integration_mapping_idx
  ON customers (integration_mapping_id);
CREATE INDEX IF NOT EXISTS logistics_carriers_integration_mapping_idx
  ON logistics_carriers (integration_mapping_id);

COMMIT;
