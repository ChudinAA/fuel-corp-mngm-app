BEGIN;

ALTER TABLE counterparty_contracts
  DROP CONSTRAINT IF EXISTS counterparty_contracts_one_counterparty_check;

ALTER TABLE counterparty_contracts
  DROP CONSTRAINT IF EXISTS counterparty_contracts_one_counterparty_or_pending_check;

ALTER TABLE counterparty_contracts
  ADD CONSTRAINT counterparty_contracts_one_counterparty_or_pending_check
  CHECK (
    num_nonnulls(supplier_id, buyer_id, carrier_id) = 1
    OR (
      num_nonnulls(supplier_id, buyer_id, carrier_id) = 0
      AND counterparty_id_1c IS NOT NULL
      AND counterparty_type IS NOT NULL
    )
  );

COMMIT;
