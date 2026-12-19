#!/usr/bin/env bash
# Restore a pg-backup.sh dump.
#   pg-restore.sh <dump-file>                  restore into a SCRATCH database (<db>_restore_test), safe
#   pg-restore.sh <dump-file> --into-live      DROP and recreate the LIVE database from the dump
#   pg-restore.sh --counts [database]          exact row count per table (default: the live database)
# The live restore asks you to type the database name first, and refuses without a terminal.
#
# Env: COMPOSE_FILE (default docker-compose.prod.yml next to this script's parent dir),
#      POSTGRES_SERVICE (default postgres), or PG_CONTAINER (Coolify: postgres-<resource uuid>). User and database come from the container's environment.
# For a live restore, stop the writers first: docker compose -f ... stop api worker
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
compose_file="${COMPOSE_FILE:-$here/../docker-compose.prod.yml}"
service="${POSTGRES_SERVICE:-postgres}"
# Coolify names containers <service>-<resource uuid>: set PG_CONTAINER to exec into it directly.
in_pg() { if [ -n "${PG_CONTAINER:-}" ]; then docker exec -i "$PG_CONTAINER" "$@"; else docker compose -f "$compose_file" exec -T "$service" "$@"; fi; }
dump="${1:-}"
mode="${2:-scratch}"
psql_c() { in_pg sh -c "$1"; }
counts() {
  psql_c "psql -U \"\$POSTGRES_USER\" -d \"$1\" -Atc \"SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1\""
}
if [ "$dump" = --counts ]; then
  # shellcheck disable=SC2016 # expanded inside the container on purpose
  counts "${2:-$(psql_c 'printf %s "$POSTGRES_DB"')}"
  exit 0
fi

[ -n "$dump" ] && [ -s "$dump" ] || { echo "usage: $0 <dump-file> [--into-live]" >&2; exit 2; }
[ "$mode" = scratch ] || [ "$mode" = --into-live ] || { echo "unknown option: $mode" >&2; exit 2; }

# shellcheck disable=SC2016 # expanded inside the container on purpose
db="$(psql_c 'printf %s "$POSTGRES_DB"')"
scratch="${db}_restore_test"

if [ "$mode" = --into-live ]; then
  target="$db"
  echo "!!! This will DROP the LIVE database '$db' and replace it with: $dump" >&2
  [ -t 0 ] || { echo "refusing: needs an interactive terminal for the confirmation" >&2; exit 1; }
  read -r -p "Type the database name ($db) to continue: " answer
  [ "$answer" = "$db" ] || { echo "aborted" >&2; exit 1; }
else
  target="$scratch"
  echo "Restoring into scratch database '$scratch' (the live '$db' is not touched)"
fi

psql_c "psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d postgres -c 'DROP DATABASE IF EXISTS \"$target\" WITH (FORCE)' -c 'CREATE DATABASE \"$target\"'"
# pg_restore reads the dump from stdin; --no-owner/--no-acl so it works whatever role made the dump.
in_pg \
  sh -c "pg_restore --no-owner --no-acl --exit-on-error -U \"\$POSTGRES_USER\" -d \"$target\"" < "$dump"
echo "restore into '$target' finished"

if [ "$mode" = scratch ]; then
  echo "Exact row counts in '$scratch' (compare: $0 --counts):"
  counts "$scratch"
  echo "Drop it when done: docker compose -f $compose_file exec -T $service sh -c 'psql -U \"\$POSTGRES_USER\" -d postgres -c \"DROP DATABASE $scratch\"'"
fi
