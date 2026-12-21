#!/bin/bash
set -e

echo "=== Post-merge setup ==="

echo "Installing dependencies..."
npm install --legacy-peer-deps

echo "Applying guarded 1C catalog migration..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0111_1c_catalog_integration.sql

echo "Applying 1C warehouse and equipment migration..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0118_1c_warehouses_equipment.sql

echo "Allowing 1C contracts with not-yet-synced counterparties..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0119_allow_unlinked_1c_contracts.sql

echo "Allowing 1C contracts without a number or date..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0120_optional_1c_contract_number_date.sql

echo "Applying international unit code migration..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0130_unit_international_code.sql

echo "Cleaning legacy warehouse VAT assignments..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0135_cleanup_legacy_warehouse_vat_locks.sql

echo "Applying contract nomenclature and unit snapshot migration..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0136_contract_nomenclature_units.sql

echo "Applying warehouse web names and inventory nomenclature migration..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0137_warehouse_web_names_and_inventory_nomenclature.sql

echo "Backfilling default flags for sole contracts..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0138_backfill_single_contract_defaults.sql

echo "Applying DB schema changes..."
# --force skips interactive confirmation prompts (stdin is closed in post-merge context).
# Drizzle push is additive-safe: uses IF NOT EXISTS for new columns/tables.
# Destructive changes (column drops) still require manual review before merging.
npx drizzle-kit push --force

echo "Applying dashboard summary configuration migration..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0127_dashboard_summary_filters_and_config_v2.sql

echo "Applying activity retention defaults and index..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0128_activity_interval_retention_index.sql

# New numbered SQL migrations after 0137 are discovered and applied in filename
# order. Historical migrations remain explicit above because older files are
# not all safe to replay.
bash scripts/apply-post-merge-migrations.sh

echo "=== Post-merge setup complete ==="
