# ADR 0003: RabbitMQ for the import pipeline and the realtime event bridge

Status: accepted

## Context

Parsing a bank export can take seconds and must not block an HTTP request. It must be retried when it
fails transiently, and a poisoned file must not loop forever. Separately, clients want live updates
(import progress, new transactions, refreshed summaries) without polling, and the API may run as
several instances.

## Decision

- `POST /imports` (REST multipart, with size/type limits and a per-household rate limit) stores the
  file under a random name, creates an `ImportJob`, and publishes `imports.process`. A separate
  **worker** process consumes it (prefetch-limited, ack/nack), retries with backoff, then
  dead-letters to `imports.dlq` and marks the job `failed`.
- A topic exchange `events` carries domain events (`ledger.transactions.changed`,
  `ingestion.import.*`, `insights.summary.changed`).
- Each API instance declares its own exclusive, auto-delete queue bound to `events` and republishes
  into an in-process PubSub, filtered by `householdId`, behind `graphql-ws` subscriptions. N instances
  need no Redis.
- Operations: `GET /ready` checks Postgres and RabbitMQ; `infra/monitor/dlq-check.sh` alerts when a
  `*.dlq` holds messages.

## Consequences

- Uploads stay fast; the worker can be scaled or restarted independently.
- Imports are idempotent (dedupe key + `ON CONFLICT DO NOTHING`), so redelivery is safe.
- One more stateful service to run on a small host (capped to about 512 MB in the compose file).
- Delivery is at-least-once; event consumers must tolerate duplicates and, after a socket reconnect,
  clients refetch what they may have missed.
