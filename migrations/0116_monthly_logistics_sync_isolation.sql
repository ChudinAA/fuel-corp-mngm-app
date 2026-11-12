-- Restore the latest non-cancelled scenario in each month. Older sync code
-- incorrectly marked every active month outdated when a different month ran.
WITH latest_per_month AS (
  SELECT DISTINCT ON (
    date_trunc('month', period_from),
    date_trunc('month', period_to)
  )
    id,
    date_trunc('month', period_from) AS month_from,
    date_trunc('month', period_to) AS month_to
  FROM logistics_monthly_syncs
  ORDER BY
    date_trunc('month', period_from),
    date_trunc('month', period_to),
    created_at DESC NULLS LAST,
    id DESC
)
UPDATE logistics_monthly_syncs AS sync
SET status = 'outdated',
    updated_at = NOW()
WHERE sync.status = 'active'
  AND EXISTS (
    SELECT 1
    FROM latest_per_month AS latest
    WHERE latest.month_from = date_trunc('month', sync.period_from)
      AND latest.month_to = date_trunc('month', sync.period_to)
      AND latest.id <> sync.id
  );

WITH latest_per_month AS (
  SELECT DISTINCT ON (
    date_trunc('month', period_from),
    date_trunc('month', period_to)
  )
    id,
    status,
    date_trunc('month', period_from) AS month_from,
    date_trunc('month', period_to) AS month_to
  FROM logistics_monthly_syncs
  ORDER BY
    date_trunc('month', period_from),
    date_trunc('month', period_to),
    created_at DESC NULLS LAST,
    id DESC
)
UPDATE logistics_monthly_syncs AS sync
SET status = 'active',
    updated_at = NOW()
FROM latest_per_month AS latest
WHERE latest.id = sync.id
  AND latest.status = 'outdated'
  AND NOT EXISTS (
    SELECT 1
    FROM logistics_monthly_syncs AS active
    WHERE active.status = 'active'
      AND date_trunc('month', active.period_from) = latest.month_from
      AND date_trunc('month', active.period_to) = latest.month_to
  );

