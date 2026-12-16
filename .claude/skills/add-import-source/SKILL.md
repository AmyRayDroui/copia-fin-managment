---
name: add-import-source
description: Add a new bank or credit-card import source (parser) to HomeLedger's ingestion domain from a real .xlsx export. Use when the user attaches or points at a bank/card export file and asks to implement a new integration, parser, source or "format #N" (e.g. T4.6).
---

# Add an import source from a real xlsx export

A source is one `Parser` (`packages/domains/ingestion/src/server/parsers/<id>.ts`), a fake fixture built in code, and a test. Reference implementation: `parsers/max.ts` with `parsers.max.test.ts`. Read both first.

## 0. The file is real personal data (non-negotiable)

The repo is **public**. The export has merchant names, card digits, holder name and amounts.

- Never `cat`/print/echo cell values, never paste them into chat, code, tests, commit messages or the PR.
- Inspect only through `scripts/inspect.mjs` (masked: digits `9`, letters `a`/`א`). Header labels print verbatim only when digit-free.
- Never copy the file into the repo or commit it (`*.xlsx` is gitignored as a guard). Work on it where it is; delete any scratch copy.
- Fixtures are **invented** data built in code (SPEC §8). No real merchant, name or amount, not even "slightly changed".
- Verification against the real file prints **aggregates only** (counts, sums, booleans), never rows.

## 1. Inspect the structure

```bash
node .claude/skills/add-import-source/scripts/inspect.mjs "<path to file.xlsx>"
```

Text columns print as distinct counts and masked shapes only. To learn the values of a category column (e.g. a transaction type that changes row meaning), ask the user to confirm that column is safe, then re-run with `--show-enums`; never use it blind, a column with few merchants would print them.

Write down: worksheets (one table each? several?), title block lines before the header, header row index and labels, footer/total rows, how dates are stored (text `dd-mm-yyyy`, ISO, Excel `Date`, serial number), how amounts are stored (number, text with `₪`/commas), sign convention (are expenses positive?), currency columns, columns that change the meaning of a row (instalments, refunds, pending). Ask the user only about what the masked output cannot answer.

## 2. Check the invariant before coding

If the file has a footer total, work out which column's sum equals it (do it in a scratch script printing only `true/false` and the difference). Pick the amount column by that evidence, not by its name.

## 3. Implement the parser

`Parser` is `{ id, detect(wb), parse(wb) }` (`parsers/parser.ts`); `parse` returns `{ rows: RawTxn[], errors: RowError[] }`, with `date` as `YYYY-MM-DD` and `amount` signed (**negative = expense**).

- File `parsers/<id>.ts`, id lowercase (`max`, `leumi`…).
- **Find tables and columns by header label** (scan the first ~10 rows), never by position or sheet name. `detect` = "a table with all required labels exists"; it must not match other sources' files, including the generic parser's. Keep the labels in one `LABEL` map.
- Reuse `parsers/values.ts` (`parseDate`, `parseAmount`, `isBlank`) and the shared `ROW_ERROR` codes; add a code to `shared/ingestion.consts.ts` **and** both `locales/en.json` and `he.json` (`rowErrors`) if you need a new one. Bad rows become `errors` with the spreadsheet row number, they never throw.
- Stop a table at the footer/total row. Row numbers must be unique and increasing across tables.
- **Dedupe safety (SPEC §6):** the key is `accountId|date|amount|description|occurrenceIndex`. Anything that makes distinct transactions share date+amount+description (instalment plans, recurring charges quoting an original date) will be silently dropped as duplicates, so pick the date that distinguishes them (usually the charge date) and say why in the doc comment.
- Document format quirks in a header comment like `max.ts` does. Parsers never use the runtime locale.

## 4. Register and expose

1. `parsers/registry.ts`: add it **before** `genericParser`.
2. `locales/en.json` + `he.json`: `sources.<id>`.
3. Web: add the id to `SOURCES` in `apps/web/src/features/ingestion/components/upload-form.tsx` and to the list in `apps/web/src/i18n-keys.test.ts`.
4. Anywhere else `grep -rn "'max'" apps packages` shows the source list (demo backend etc.).

## 5. Fake fixtures and tests

- Add builders to `src/server/testing.ts` mirroring the real layout (sheet names, title block, header, footer) filled with invented rows. Reuse `xlsxSheetsBuffer`.
- Tests in `parsers.<id>.test.ts`: detect true for its file and false for generic/other sources' files; every table parsed; signs and amounts; date rule incl. the dedupe-sensitive case; each error code; footer ignored; labels found when columns are reordered; a processor-level auto-detect + re-import test (re-import inserts 0, next statement inserts only new rows). Coverage gates apply (90 lines, 85 branches).
- Mutation-check the important rules: break the sign / date choice / second table on purpose, see tests fail, restore.

## 6. Verify against the real file (aggregates only)

Build (`pnpm --filter @hl/ingestion build`) and run a scratch script (scratchpad, not the repo) that loads the real file through the registry and prints only: selected parser id, row/error counts, whether Σ amounts equals the footer total(s), count of refunds, date validity, dedupe keys distinct, and the date-rule split. All must hold. Delete scratch copies afterwards.

## 7. Gates, leak scan, commit

```bash
pnpm --filter @hl/ingestion lint && pnpm --filter @hl/ingestion typecheck && pnpm --filter @hl/ingestion test
pnpm i18n:check && pnpm boundaries && pnpm lint
```

Leak scan: grep the repo for the real merchant names, holder name and card digits (kept in a scratch script, never in the repo). Only generic words may match. Tick the task in `TASKS.md` (local, gitignored). Commit message describes the format in general terms; no data. Include the commit attribution trailer the session requires.

## Using this skill

Tell Claude: "add an import source from `<path to export>`" (optionally the task id). Claude runs the steps above, asks only about what the masked inspection can't settle, and stops after step 7 with the diff ready to commit.
