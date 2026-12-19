#!/usr/bin/env bash
# Nightly Postgres backup: pg_dump (custom format, already compressed) from the compose postgres
# container -> local dir -> S3. Exits non-zero on any failure.
#
# Env (all optional except BACKUP_S3_URI unless BACKUP_SKIP_UPLOAD=1):
#   COMPOSE_FILE        compose file (default: docker-compose.prod.yml next to this script's parent dir)
#   BACKUP_DIR          local backups (default: /var/backups/homeledger)
#   BACKUP_KEEP_DAYS    delete local dumps older than this (default: 14)
#   BACKUP_S3_URI       s3://bucket/prefix   (credentials: the instance's IAM role/user, never this repo)
#   BACKUP_SKIP_UPLOAD  1 = local dump only (tests)
#   POSTGRES_SERVICE    compose service name (default: postgres)
#   PG_CONTAINER        container name instead of compose (Coolify: postgres-<resource uuid>)
#   HEALTHCHECK_PING_URL  optional healthchecks.io-style URL: pinged on success, URL/fail on failure
# S3 retention: set a bucket lifecycle rule (e.g. expire after 30-90 days); this script does not delete from S3.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
compose_file="${COMPOSE_FILE:-$here/../docker-compose.prod.yml}"
backup_dir="${BACKUP_DIR:-/var/backups/homeledger}"
keep_days="${BACKUP_KEEP_DAYS:-14}"
service="${POSTGRES_SERVICE:-postgres}"
# Coolify names containers <service>-<resource uuid>: set PG_CONTAINER to exec into it directly.
in_pg() { if [ -n "${PG_CONTAINER:-}" ]; then docker exec -i "$PG_CONTAINER" "$@"; else docker compose -f "$compose_file" exec -T "$service" "$@"; fi; }

ping() { [ -n "${HEALTHCHECK_PING_URL:-}" ] && curl -fsS -m 10 --retry 3 -o /dev/null "${HEALTHCHECK_PING_URL}$1" || true; }
fail() { echo "pg-backup: FAILED: $*" >&2; ping /fail; exit 1; }
trap 'fail "unexpected error on line $LINENO"' ERR

[ "${BACKUP_SKIP_UPLOAD:-0}" = 1 ] || [ -n "${BACKUP_S3_URI:-}" ] || fail "BACKUP_S3_URI is not set (or set BACKUP_SKIP_UPLOAD=1)"
case "$keep_days" in '' | *[!0-9]*) fail "BACKUP_KEEP_DAYS must be a number" ;; esac

mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$backup_dir/homeledger-$stamp.dump"

# Dump to a temp name first so a failed run never leaves a half-written file that looks like a backup.
# -T: no TTY. User/db come from the container's own environment, so no password is needed or logged.
in_pg \
  sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$file.partial"
[ -s "$file.partial" ] || fail "empty dump"
mv "$file.partial" "$file"
chmod 600 "$file"
echo "pg-backup: wrote $file ($(wc -c < "$file") bytes)"

if [ "${BACKUP_SKIP_UPLOAD:-0}" != 1 ]; then
  aws s3 cp --only-show-errors "$file" "${BACKUP_S3_URI%/}/$(basename "$file")" || fail "S3 upload failed"
  echo "pg-backup: uploaded to ${BACKUP_S3_URI%/}/"
fi

find "$backup_dir" -maxdepth 1 -name 'homeledger-*.dump' -mtime +"$keep_days" -print -delete || fail "local pruning failed"
rm -f "$backup_dir"/*.partial
ping ""
echo "pg-backup: ok"
