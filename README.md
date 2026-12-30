# HomeLedger

A household finance tracker: import your bank and credit-card exports (`.xlsx`), get them
categorized automatically, and watch budgets and monthly trends update live on web and mobile.
English and Hebrew (RTL) from day one.

It is also a showcase of a domain-separated TypeScript monorepo: enforced module boundaries, an
event-driven import pipeline, exact money handling, and a boring, self-hosted deployment.

> All data in this repo, the demo mode and the seed script is fake. Real statements are never
> committed (`*.xlsx` is git-ignored; fixtures are generated in code).

## Features

- Upload a bank or card export; a worker parses it (Max credit card, Bank Otsar Ha-Hayal and a
  generic xlsx/csv parser behind a plugin interface), categorizes it with your rules, and
  de-duplicates it, so re-importing an overlapping file is safe.
- Live progress and live dashboard updates over GraphQL subscriptions (`graphql-ws`).
- Dashboard: month summary, category breakdown, six-month trend, budgets (planned vs. actual).
- Households with several members and invites; sign-in through Clerk.
- English and Hebrew with correct RTL layout on web and mobile, from the same ICU catalogs.

## Architecture

```mermaid
flowchart LR
  web["Next.js web (Vercel)"] -->|session| clerk["Clerk (identity only)"]
  mobile["Expo mobile"] -->|session| clerk
  web -->|HTTPS / WSS + JWT| proxy["Coolify proxy (TLS)"]
  mobile -->|HTTPS / WSS + JWT| proxy
  proxy --> api["NestJS API<br/>GraphQL, uploads, JWT check"]
  api --> pg[("PostgreSQL")]
  api -- "publish" --> mq{{"RabbitMQ"}}
  mq -- "events: per-instance queue,<br/>relayed to subscriptions" --> api
  mq -- "imports.process" --> worker["Worker (NestJS)<br/>parse xlsx, write transactions"]
  worker --> pg
  worker -- "progress / completed events" --> mq
```

The API composes the domain modules; the worker composes only the ingestion worker module. The
worker never talks to clients: it writes through the `ledger` service and publishes events, which the
API relays to the right household's subscribers.

## Tech stack

TypeScript (strict), pnpm workspaces + Turborepo, NestJS + Apollo (code-first GraphQL), Prisma 7 +
PostgreSQL, RabbitMQ, Clerk, Next.js (App Router) + Tailwind, Expo (React Native), `next-intl` /
`i18next` with ICU catalogs, Vitest + Testcontainers + Playwright, dependency-cruiser, Docker +
Coolify, GitHub Actions, Vercel.

## Repository layout

```
apps/
  api/  worker/  web/  mobile/     composition only: no business logic
packages/
  kernel/                          generic, knows nothing about finance
    money/  i18n/  messaging/  realtime/  tenancy/
  domains/                         one package per capability (src/shared, src/server, src/client, locales/)
    identity/  accounts/  ledger/  categorization/  budgeting/  ingestion/  insights/  bills/
    networth/  goals/  exports/  connections/
  db/                              Prisma multi-file schema (one .prisma per domain) + client
  graphql/                         codegen output shared by web and mobile
  config/                          tsconfig / eslint presets
infra/                             production compose (Coolify), backup and monitoring scripts
docs/                              deployment runbook, backup/restore, ADRs
```

## Quick start (development)

Requires Node 20.19+ (22 works), pnpm (via corepack: `corepack enable`) and Docker.

```sh
pnpm install
cp .env.example .env            # then edit; see below
pnpm dev:infra                  # Postgres + RabbitMQ in Docker
pnpm db:seed                    # fake demo household with 12 months of transactions
pnpm --filter @hl/api dev       # API on :4000
pnpm --filter @hl/worker dev    # import worker
pnpm --filter @hl/web dev       # web on :3000
pnpm mobile                     # Expo
```

- If ports 5432 / 5672 / 15672 are taken, set `POSTGRES_PORT`, `RABBITMQ_PORT`, `RABBITMQ_MGMT_PORT`
  in `.env` (for example `RABBITMQ_PORT=5673`) and change the ports in `DATABASE_URL` /
  `RABBITMQ_URL` to match.
- Auth: the API uses Clerk by default; put your Clerk **development** instance keys in `.env`
  (never commit them). For local work without Clerk, opt in to `AUTH_PROVIDER=fake` with your own
  random `FAKE_AUTH_SECRET` (see `.env.example`); the API refuses it in production.
- **Demo modes with zero keys** (dev builds only, fake in-memory data, no API, no Clerk):
  `NEXT_PUBLIC_HL_DEMO=1 pnpm --filter @hl/web dev` and `pnpm mobile:demo`.

More detail: [`apps/web/README.md`](apps/web/README.md), [`apps/mobile/README.md`](apps/mobile/README.md).

## Tests and checks

```sh
pnpm lint            # eslint, prettier --check, i18n key parity, boundary check and its self-test
pnpm typecheck
pnpm test            # unit tests with coverage gates (no Docker)
pnpm test:int        # integration tests: Postgres + RabbitMQ via Testcontainers (needs Docker)
pnpm e2e             # Playwright smoke in en and he (demo mode)
pnpm build
```

## Deployment

The web app deploys to Vercel. The backend (API, worker, Postgres, RabbitMQ) is one Docker Compose
stack on a Coolify server, behind Coolify's proxy (automatic HTTPS); Coolify builds it from this repo
and redeploys on every push to `main`. See [`docs/deploy-coolify.md`](docs/deploy-coolify.md)
(provisioning runbook, Clerk production setup, rollback, monitoring) and
[`docs/backup-restore.md`](docs/backup-restore.md). Files: [`infra/`](infra).

## Security notes

- No real financial data anywhere in the repo, the seed, the demos or screenshots.
- Clerk keys live in your local `.env` and in the production host's `.env` (mode 600), never in the
  repo. Only the publishable key (public by design) is inlined into the web build on Vercel.
- Auth fails closed: Clerk by default; the fake provider must be requested by name and is rejected when
  `NODE_ENV=production`. Tenant isolation: every resolver scopes by the household from the auth context.
- Upload rate limit, GraphQL depth/complexity limits, a CORS allowlist and zod-validated env at boot; uploaded files get random names and
  are deleted after a retention period.
- In production nothing in the stack publishes a host port: only the API is routed by the proxy; Postgres and RabbitMQ are reachable only inside the stack.

## Architecture decisions

1. [Clerk for identity only; households in our database](docs/adr/0001-clerk-identity-only.md)
2. [Domain-separated monorepo with enforced boundaries](docs/adr/0002-domain-monorepo-boundaries.md)
3. [RabbitMQ import pipeline and realtime event bridge](docs/adr/0003-rabbitmq-import-pipeline-and-realtime.md)
4. [Money as 2-decimal numbers, NUMERIC(14,2), signed amounts](docs/adr/0004-money-numeric-signed.md)
