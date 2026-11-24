-- Read-only preview for the two confirmed production contract-sync requests.
-- Run this first and verify the counts before running the cleanup script.

WITH request_ids(request_id, expected_items) AS (
  VALUES
    ('9d8b3bd7-52f6-4674-a2c0-6d40dbad991c'::uuid, 55),
    ('2407f205-f293-4e22-ae4a-2e34b345dd76'::uuid, 100)
),
pending AS (
  SELECT l.id, l.request_id, l.entity_id
  FROM integration_change_logs l
  JOIN request_ids r ON r.request_id = l.request_id
  WHERE l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL
),
pool AS (
  SELECT DISTINCT entity_id
  FROM pending
  WHERE entity_id IS NOT NULL
)
SELECT
  r.request_id,
  r.expected_items,
  COUNT(p.id)::int AS pending_log_rows,
  COUNT(DISTINCT p.entity_id)::int AS distinct_contract_ids,
  COUNT(c.id)::int AS existing_contract_rows,
  COUNT(*) FILTER (
    WHERE c.id IS NOT NULL
      AND c.supplier_id IS NULL
      AND c.buyer_id IS NULL
      AND c.carrier_id IS NULL
  )::int AS unlinked_contract_rows
FROM request_ids r
LEFT JOIN pending p ON p.request_id = r.request_id
LEFT JOIN counterparty_contracts c ON c.id = p.entity_id
GROUP BY r.request_id, r.expected_items
ORDER BY r.expected_items;

WITH request_ids(request_id) AS (
  VALUES
    ('9d8b3bd7-52f6-4674-a2c0-6d40dbad991c'::uuid),
    ('2407f205-f293-4e22-ae4a-2e34b345dd76'::uuid)
),
pool AS (
  SELECT DISTINCT l.entity_id
  FROM integration_change_logs l
  JOIN request_ids r ON r.request_id = l.request_id
  WHERE l.entity_type = 'counterparty_contracts'
    AND l.outcome = 'created'
    AND l.reviewed_at IS NULL
    AND l.entity_id IS NOT NULL
)
SELECT
  (SELECT COUNT(*)::int
   FROM counterparty_contracts child
   JOIN pool p ON p.entity_id = child.parent_contract_id) AS contract_references,
  (SELECT COUNT(*)::int
   FROM prices price
   JOIN pool p ON p.entity_id = price.contract_id) AS price_references,
  (SELECT COUNT(*)::int
   FROM delivery_cost delivery
   JOIN pool p ON p.entity_id = delivery.contract_id) AS delivery_cost_references;
