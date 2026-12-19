#!/usr/bin/env bash
# Alert when any dead-letter queue (`*.dlq`, e.g. `imports.dlq`) holds messages. Run from cron or a
# systemd timer on the host (every 5-15 minutes). Exit 0 = all DLQs empty, 1 = messages waiting
# (or the check itself failed). Asks RabbitMQ through `rabbitmqctl` inside the container, so no
# management UI or credentials are needed.
#
# Env:
#   COMPOSE_FILE          compose file (default: docker-compose.prod.yml next to this script's parent dir)
#   RABBITMQ_SERVICE      compose service name (default: rabbitmq)
#   RABBITMQ_CONTAINER    container name instead of compose (Coolify: rabbitmq-<resource uuid>)
#   HEALTHCHECK_PING_URL  optional healthchecks.io-style URL: pinged on success, URL/fail otherwise
#                         (the service also alerts you if pings STOP arriving, i.e. cron/host is dead)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
compose_file="${COMPOSE_FILE:-$here/../docker-compose.prod.yml}"
service="${RABBITMQ_SERVICE:-rabbitmq}"
# Coolify names containers <service>-<resource uuid>: set RABBITMQ_CONTAINER to exec into it directly.
in_mq() { if [ -n "${RABBITMQ_CONTAINER:-}" ]; then docker exec -i "$RABBITMQ_CONTAINER" "$@"; else docker compose -f "$compose_file" exec -T "$service" "$@"; fi; }

ping() { [ -n "${HEALTHCHECK_PING_URL:-}" ] && curl -fsS -m 10 --retry 3 -o /dev/null "${HEALTHCHECK_PING_URL}$1" || true; }

if ! out="$(in_mq rabbitmqctl list_queues -q name messages 2>&1)"; then
  echo "dlq-check: could not query RabbitMQ: $out" >&2
  ping /fail
  exit 1
fi

# "name<TAB>count" per line; keep dead-letter queues with a non-zero count.
dead="$(printf '%s\n' "$out" | awk '$1 ~ /\.dlq$/ && $2 > 0 { printf "%s=%s ", $1, $2 }')"
if [ -n "$dead" ]; then
  echo "dlq-check: ALERT: dead-lettered messages waiting: $dead" >&2
  echo "Inspect: docker compose -f $compose_file exec rabbitmq rabbitmqctl list_queues name messages" >&2
  ping /fail
  exit 1
fi

echo "dlq-check: ok (no dead-lettered messages)"
ping ""
