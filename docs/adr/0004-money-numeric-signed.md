# ADR 0004: Money as 2-decimal numbers, NUMERIC(14,2) in the database, signed amounts

Status: accepted

## Context

Budget totals must not drift by cents, and parsing messy bank exports ("1,234.56", "1.234,56") must
not depend on the runtime locale.

## Decision

- A `Money` is a JS `number` with exactly 2 decimals. The GraphQL `Money` scalar serializes as Float
  and rejects input with more than 2 decimals.
- The database column is `NUMERIC(14,2)`, never `DOUBLE PRECISION`, so `SUM()` is exact. Aggregations
  (month summaries, budget actuals) run in SQL.
- `kernel/money` is the only place that converts or does arithmetic (`round2`, `sum` accumulating in
  hundredths, `format`, `parse`). Prisma `Decimal` becomes `number` in repositories only, through one
  helper.
- Amounts are **signed**: negative is an expense, positive is income. One column, no separate
  debit/credit, no per-type sign rules downstream. Parsers normalize their source's convention.
- Never compare money with `===` outside `kernel/money`; the dedupe key uses `amount.toFixed(2)`.

## Consequences

- Totals equal SQL `SUM` exactly (tests compare against `SUM` on the seeded dataset).
- Floats remain at the edges (JSON, JS arithmetic), contained by the single module that owns them.
- Single-currency per account: no FX conversion in the MVP.
