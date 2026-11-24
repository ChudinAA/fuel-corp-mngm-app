BEGIN;

ALTER TABLE counterparty_contracts
  ALTER COLUMN contract_number DROP NOT NULL,
  ALTER COLUMN contract_date DROP NOT NULL;

COMMIT;
