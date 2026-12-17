# ADR 0002: Domain-separated monorepo with enforced boundaries

Status: accepted

## Context

One person builds web, mobile, API and worker. Without structure, finance logic leaks into apps and
domains start importing each other's internals, which makes later extraction or reuse expensive.

## Decision

- pnpm workspaces + Turborepo. `apps/*` are composition only. `packages/kernel/*` is generic and
  knows nothing about finance (money, i18n, messaging, realtime, tenancy). `packages/domains/*` is one
  package per business capability, each split into `src/shared`, `src/server`, `src/client`.
- Domains form a DAG (for example `ledger` -> `accounts` -> `identity`); a domain reaches another
  only through its public entry points and never reads another domain's tables.
- Cross-domain reactions use events where practical.
- The rules are **enforced in CI** by dependency-cruiser (`pnpm boundaries`), with a deliberately
  violating fixture (`pnpm boundaries:selftest`) that must fail, so the check cannot silently rot.
- Web and mobile share each domain's `src/client` (GraphQL operations and hooks); only UI is per platform.

## Consequences

- Boundaries are a build failure, not a convention.
- Adding a bank format or an auth provider is one file behind an interface.
- More packages and config than a single app needs; accepted for the reuse and the showcase value.
- The hoisted `node-linker` (needed by Expo) means undeclared dependencies can slip through locally and
  only fail in a pruned Docker build; the deploy images are built with `turbo prune` to catch that.
