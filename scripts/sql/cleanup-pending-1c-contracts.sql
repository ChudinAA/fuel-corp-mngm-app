-- Destructively removes only the 155 contracts from the two reviewed requests.
-- Pause 1C contract sync, run preview-pending-1c-contracts.sql, and verify its
-- results before running this script in the production SQL console.
-- Every precondition is checked again in this transaction. Any mismatch raises
-- an error; roll back the failed transaction and stop rather than editing IDs.

BEGIN;

DO $cleanup$
DECLARE
  request_55 uuid := '9d8b3bd7-52f6-4674-a2c0-6d40dbad991c';
  request_100 uuid := '2407f205-f293-4e22-ae4a-2e34b345dd76';
  pending_55 integer;
  pending_100 integer;
  pending_rows integer;
  distinct_contracts integer;
  null_entity_rows integer;
  existing_contract_rows integer;
  soft_deleted_contract_rows integer;
  request_log_55 integer;
  request_log_100 integer;
  dependent_contract_rows integer;
  dependent_price_rows integer;
  dependent_delivery_rows integer;
  deleted_rows integer;
  closed_queue_rows integer;
BEGIN
  -- Lock the exact review entries and contract records against concurrent
  -- approval, rejection, or updates while the guarded cleanup runs.
  PERFORM 1
  FROM integration_change_logs l
  WHERE l.request_id IN (request_55, request_100)
    AND l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL
  FOR UPDATE;

  PERFORM 1
  FROM counterparty_contracts c
  WHERE c.id IN (
    SELECT l.entity_id
    FROM integration_change_logs l
    WHERE l.request_id IN (request_55, request_100)
      AND l.entity_type = 'counterparty_contracts'
      AND l.outcome = 'created'
      AND l.reviewed_at IS NULL
      AND l.entity_id IS NOT NULL
  )
  FOR UPDATE;

  SELECT COUNT(*)::int INTO pending_55
  FROM integration_change_logs l
  WHERE l.request_id = request_55
    AND l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL;

  SELECT COUNT(*)::int INTO pending_100
  FROM integration_change_logs l
  WHERE l.request_id = request_100
    AND l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL;

  IF pending_55 <> 55 OR pending_100 <> 100 THEN
    RAISE EXCEPTION
      'Stopped: expected 55 and 100 pending contract logs, found % and %.',
      pending_55, pending_100;
  END IF;

  SELECT COUNT(*)::int,
         COUNT(DISTINCT l.entity_id)::int,
         COUNT(*) FILTER (WHERE l.entity_id IS NULL)::int
  INTO pending_rows, distinct_contracts, null_entity_rows
  FROM integration_change_logs l
  WHERE l.request_id IN (request_55, request_100)
    AND l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL;

  IF pending_rows <> 155 OR distinct_contracts <> 155 OR null_entity_rows <> 0 THEN
    RAISE EXCEPTION
      'Stopped: expected 155 unique contract rows; found %, unique %, null entity IDs %.',
      pending_rows, distinct_contracts, null_entity_rows;
  END IF;

  SELECT COUNT(*)::int,
         COUNT(*) FILTER (WHERE c.deleted_at IS NOT NULL)::int
  INTO existing_contract_rows, soft_deleted_contract_rows
  FROM integration_change_logs l
  JOIN counterparty_contracts c ON c.id = l.entity_id
  WHERE l.request_id IN (request_55, request_100)
    AND l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL;

  IF existing_contract_rows <> 155 OR soft_deleted_contract_rows <> 0 THEN
    RAISE EXCEPTION
      'Stopped: expected 155 active contracts; found %, soft-deleted %.',
      existing_contract_rows, soft_deleted_contract_rows;
  END IF;

  SELECT COUNT(*)::int INTO request_log_55
  FROM integration_request_logs r
  WHERE r.method = 'POST'
    AND r.path LIKE '%/contracts/sync'
    AND r.request_id = request_55
    AND r.item_count = 55;

  SELECT COUNT(*)::int INTO request_log_100
  FROM integration_request_logs r
  WHERE r.method = 'POST'
    AND r.path LIKE '%/contracts/sync'
    AND r.request_id = request_100
    AND r.item_count = 100;

  IF request_log_55 <> 1 OR request_log_100 <> 1 THEN
    RAISE EXCEPTION
      'Stopped: expected one request log per batch, found 55-batch % and 100-batch %.',
      request_log_55, request_log_100;
  END IF;

  SELECT COUNT(*)::int INTO dependent_contract_rows
  FROM counterparty_contracts child
  WHERE child.parent_contract_id IN (
    SELECT l.entity_id
    FROM integration_change_logs l
    WHERE l.request_id IN (request_55, request_100)
      AND l.entity_type = 'counterparty_contracts'
      AND l.outcome = 'created'
      AND l.reviewed_at IS NULL
      AND l.entity_id IS NOT NULL
  );

  SELECT COUNT(*)::int INTO dependent_price_rows
  FROM prices price
  WHERE price.contract_id IN (
    SELECT l.entity_id
    FROM integration_change_logs l
    WHERE l.request_id IN (request_55, request_100)
      AND l.entity_type = 'counterparty_contracts'
      AND l.outcome = 'created'
      AND l.reviewed_at IS NULL
      AND l.entity_id IS NOT NULL
  );

  SELECT COUNT(*)::int INTO dependent_delivery_rows
  FROM delivery_cost delivery
  WHERE delivery.contract_id IN (
    SELECT l.entity_id
    FROM integration_change_logs l
    WHERE l.request_id IN (request_55, request_100)
      AND l.entity_type = 'counterparty_contracts'
      AND l.outcome = 'created'
      AND l.reviewed_at IS NULL
      AND l.entity_id IS NOT NULL
  );

  IF dependent_contract_rows <> 0
     OR dependent_price_rows <> 0
     OR dependent_delivery_rows <> 0 THEN
    RAISE EXCEPTION
      'Stopped: dependent rows found (contracts %, prices %, delivery costs %).',
      dependent_contract_rows, dependent_price_rows, dependent_delivery_rows;
  END IF;

  DELETE FROM counterparty_contracts c
  USING integration_change_logs l
  WHERE l.request_id IN (request_55, request_100)
    AND l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL
    AND l.entity_id = c.id;

  GET DIAGNOSTICS deleted_rows = ROW_COUNT;
  IF deleted_rows <> 155 THEN
    RAISE EXCEPTION 'Stopped: expected to delete 155 contracts, deleted %.', deleted_rows;
  END IF;

  -- Keep the change log as history, but remove these exact rows from the
  -- administrator's pending-review queue. reviewed_by_id remains NULL because
  -- this is a user-run SQL cleanup, not an in-app approval/rejection.
  UPDATE integration_change_logs l
  SET reviewed_at = clock_timestamp(),
      reviewed_by_id = NULL
  WHERE l.request_id IN (request_55, request_100)
    AND l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL;

  GET DIAGNOSTICS closed_queue_rows = ROW_COUNT;
  IF closed_queue_rows <> 155 THEN
    RAISE EXCEPTION
      'Stopped: expected to close 155 pending review rows, closed %.',
      closed_queue_rows;
  END IF;
END
$cleanup$;

COMMIT;

-- Expected result: 0 pending rows and 0 remaining contracts for these old logs.
WITH request_ids(request_id) AS (
  VALUES
    ('9d8b3bd7-52f6-4674-a2c0-6d40dbad991c'::uuid),
    ('2407f205-f293-4e22-ae4a-2e34b345dd76'::uuid)
)
SELECT
  COUNT(*) FILTER (WHERE l.reviewed_at IS NULL)::int AS remaining_pending_rows,
  COUNT(c.id)::int AS remaining_old_contract_rows
FROM integration_change_logs l
JOIN request_ids r ON r.request_id = l.request_id
LEFT JOIN counterparty_contracts c ON c.id = l.entity_id
WHERE l.entity_type = 'counterparty_contracts'
  AND l.outcome = 'created';
