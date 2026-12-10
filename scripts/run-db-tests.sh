#!/usr/bin/env bash
set -euo pipefail

CONTAINER="${PG_CONTAINER:-vasudhaiva-pg}"
PGUSER="${PG_USER:-postgres}"
FRESH_DB="${PG_FRESH_DB:-vasudhaiva_test_fresh}"

echo "==> Creating fresh test database: ${FRESH_DB}"
docker exec "$CONTAINER" psql -U "$PGUSER" -c "DROP DATABASE IF EXISTS ${FRESH_DB};"
docker exec "$CONTAINER" psql -U "$PGUSER" -c "CREATE DATABASE ${FRESH_DB};"
docker exec -i "$CONTAINER" psql -U "$PGUSER" -d "$FRESH_DB" -v ON_ERROR_STOP=1 -q < supabase/tests/harness_stub.sql

for f in supabase/migrations/*.sql; do
  docker exec -i "$CONTAINER" psql -U "$PGUSER" -d "$FRESH_DB" -v ON_ERROR_STOP=1 -q < "$f"
done

docker exec -i "$CONTAINER" psql -U "$PGUSER" -d "$FRESH_DB" -v ON_ERROR_STOP=1 -q < supabase/seed/seed.sql

for t in \
  supabase/tests/admin_operations_test.sql \
  supabase/tests/phase1_integrity_test.sql \
  supabase/tests/phase2_commerce_test.sql \
  supabase/tests/phase3_financial_test.sql \
  supabase/tests/phase4_payment_test.sql \
  supabase/tests/phase5_refunds_orders_test.sql \
  supabase/tests/phase6_security_test.sql
do
  echo "==> Running $t"
  docker exec -i "$CONTAINER" psql -U "$PGUSER" -d "$FRESH_DB" -v ON_ERROR_STOP=1 -q < "$t"
done

PG_DB="$FRESH_DB" PG_CONTAINER="$CONTAINER" PG_USER="$PGUSER" node supabase/tests/phase2_concurrency_test.mjs
PG_DB="$FRESH_DB" PG_CONTAINER="$CONTAINER" PG_USER="$PGUSER" node supabase/tests/phase3_concurrency_test.mjs
PG_DB="$FRESH_DB" PG_CONTAINER="$CONTAINER" PG_USER="$PGUSER" node supabase/tests/phase4_concurrency_test.mjs
PG_DB="$FRESH_DB" PG_CONTAINER="$CONTAINER" PG_USER="$PGUSER" node supabase/tests/phase5_concurrency_test.mjs

echo "==> All SQL and concurrency tests PASSED on ${FRESH_DB}"
