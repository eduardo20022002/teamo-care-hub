#!/usr/bin/env bash
# Testes de RLS (pgTAP) num Postgres 15 descartável, SEM tocar em nenhum
# projeto Supabase. Cria um banco novo, aplica o shim do Supabase e todas as
# migrações de supabase/migrations, e roda supabase/tests/*_test.sql.
#
# Requisitos: psql + Postgres 15 com a extensão pgtap (ex.: pacote
# postgresql-15-pgtap) acessível via PGHOST/PGPORT/PGUSER.
# Alternativa com a stack oficial: `supabase start && supabase test db`.
#
# Uso: PGHOST=/tmp PGPORT=54329 PGUSER=postgres scripts/test-rls.sh
set -euo pipefail
shopt -s nullglob
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${RLS_TEST_DB:-teamo_rls_test}"
case "${PGHOST:-localhost}" in
  *supabase.co*|*supabase.com*) echo "Recusado: este script só roda em Postgres local." >&2; exit 2;;
esac
P="psql -v ON_ERROR_STOP=1 -q -X"

$P -d postgres -c "DROP DATABASE IF EXISTS $DB" >/dev/null 2>&1
$P -d postgres -c "CREATE DATABASE $DB" -c "ALTER DATABASE $DB SET search_path = public, extensions" >/dev/null
$P -d "$DB" -f "$ROOT/supabase/tests/support/supabase_shim.sql" >/dev/null

failed_migrations=0
for f in "$ROOT"/supabase/migrations/*.sql; do
  if ! $P -1 -d "$DB" -f "$f" >/dev/null 2>/tmp/rls-mig.err; then
    failed_migrations=$((failed_migrations + 1))
    echo "AVISO: migração não aplicou no Postgres local: $(basename "$f")"
    grep -m1 ERROR /tmp/rls-mig.err | sed 's/^/        /' || true
  fi
done
echo "Migrações com falha local: $failed_migrations"

status=0
for t in "$ROOT"/supabase/tests/*_test.sql; do
  echo "== $(basename "$t")"
  out="$(psql -X -q -t -A -d "$DB" -f "$t" 2>&1 || true)"
  echo "$out" | grep -E "^(ok|not ok|#)|ERROR" || true
  if echo "$out" | grep -qE '^not ok|ERROR|Looks like'; then status=1; fi
done
[ "$status" -eq 0 ] && echo "RLS: todos os testes passaram" || echo "RLS: há falhas"
exit $status
