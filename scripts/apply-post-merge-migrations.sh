#!/bin/bash
set -euo pipefail
export LC_ALL=C

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATIONS_DIR="${POST_MERGE_MIGRATIONS_DIR:-$ROOT_DIR/migrations}"
# Keep this at the newest migration explicitly handled by post-merge.sh.
# New files must use a higher four-digit version and be safe to rerun: this
# post-merge hook intentionally reapplies them on later runs.
BASELINE_VERSION="${POST_MERGE_MIGRATION_BASELINE:-0137}"

if [[ ! "$BASELINE_VERSION" =~ ^[0-9]{4}$ ]]; then
  echo "Invalid post-merge migration baseline: $BASELINE_VERSION" >&2
  exit 1
fi

if [[ ! -d "$MIGRATIONS_DIR" ]]; then
  echo "Migration directory not found: $MIGRATIONS_DIR" >&2
  exit 1
fi

shopt -s nullglob
declare -A seen_versions=()
migrations_to_apply=()

for migration in "$MIGRATIONS_DIR"/[0-9]*.sql; do
  filename="$(basename "$migration")"
  if [[ ! "$filename" =~ ^([0-9]{4})_.+\.sql$ ]]; then
    echo "Invalid numbered migration filename: $filename" >&2
    exit 1
  fi

  version="${BASH_REMATCH[1]}"
  if (( 10#$version <= 10#$BASELINE_VERSION )); then
    continue
  fi

  if [[ -n "${seen_versions[$version]:-}" ]]; then
    echo "Duplicate post-merge migration version $version: ${seen_versions[$version]} and $filename" >&2
    exit 1
  fi
  seen_versions[$version]="$filename"
  migrations_to_apply+=("$migration")
done

applied_count=0
for migration in "${migrations_to_apply[@]}"; do
  filename="$(basename "$migration")"
  if [[ -z "${DATABASE_URL:-}" ]]; then
    echo "DATABASE_URL is required to apply $filename" >&2
    exit 1
  fi

  echo "Applying automatically discovered migration $filename..."
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
  applied_count=$((applied_count + 1))
done

if (( applied_count == 0 )); then
  echo "No numbered SQL migrations newer than $BASELINE_VERSION to apply."
fi
