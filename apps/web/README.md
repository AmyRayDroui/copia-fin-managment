# @hl/web

Next.js (App Router) web app: composition only. Business operations and typed documents come from
the domains' `src/client` (through `@hl/graphql`), strings from the domains' `locales/`.

## Run

```sh
pnpm dev:infra && pnpm db:seed            # Postgres, RabbitMQ, fake demo household (once)
pnpm --filter @hl/api dev                  # API on :4000 (AUTH_PROVIDER=clerk needs the Clerk keys)
pnpm --filter @hl/web dev                  # web on :3000
```

Env comes from the repo-root `.env` (see `.env.example`, "Web" section): `CLERK_PUBLISHABLE_KEY` +
`CLERK_SECRET_KEY` from your Clerk **development** instance, `NEXT_PUBLIC_API_URL`, and on the API
`CORS_ORIGINS=http://localhost:3000` + `CLERK_AUTHORIZED_PARTIES=http://localhost:3000`.

### Without Clerk keys

- **Build / CI**: `pnpm build` needs no keys. `next.config.ts` substitutes a placeholder
  publishable key (`pk_test_` + base64 of `<host>$`) so the build and the server start; sign-in
  can't work with it. Real deployments must pass real keys at build time (`NEXT_PUBLIC_*` is inlined).
- **Looking at the UI**: demo mode renders every page (dashboard, transactions, import, settings)
  from an in-memory fake API (`packages/demo`, shared with mobile: pagination, filters, categorize, a simulated
  import with progress events, accounts/categories/rules/budgets CRUD), with no Clerk and no API:

  ```sh
  NEXT_PUBLIC_HL_DEMO=1 pnpm --filter @hl/web dev
  ```

  It is guarded twice: `NODE_ENV !== 'production'` and the flag, both in the literal form the
  bundler folds away, so a production build contains none of it (`@hl/demo`,
  `src/components/demo-providers.tsx`, and the `proxy.ts` bypass). Fake data only (SPEC §13).

## Layout

```
src/app/            routes + root layout (html lang/dir, fonts, providers). Thin.
src/proxy.ts        Clerk middleware (Next 16 name for middleware): everything but /sign-in, /sign-up
src/i18n/request.ts next-intl config: locale from cookie `hl-locale`, else Accept-Language, else en
src/components/     app shell (app bar, page nav), locale + theme switchers, providers, dialog/toast,
                    LiveUpdates (the realtime subscriptions, mounted once in the shell)
src/features/<d>/   one folder per domain: components/ (tsx, UI) + lib/ (ts, pure logic)
                    insights, budgeting (dashboard), ledger (transactions), ingestion (import),
                    settings (accounts, categories, rules, budgets, household, language)
src/lib/            formatting, theme, locale, Apollo client + cache policies, live cache handlers,
                    toast list, demo backend/link
e2e/                Playwright smoke tests (see "End-to-end tests")
```

## Adding things

- **A page**: `src/app/<route>/page.tsx` renders a component from `src/features/<domain>/components`.
  Add the link to `NAV_ITEMS` in `components/nav.tsx` (inline in the app bar from `md`, a bottom tab
  bar on phones) and its label to `common.nav.*`.
- **A query / mutation**: write it in `packages/domains/<domain>/src/client/<domain>.graphql`, run
  `pnpm --filter @hl/graphql generate` (turbo does it before builds), export the generated
  `XxxDocument` / types from that domain's `src/client/index.ts`, then
  `useQuery(XxxDocument, ...)` from `@apollo/client/react` in a feature component.
  To serve it in demo mode add it to `packages/demo` (one file per domain).
- **A subscription**: the same, with a `subscription` operation. The split link in
  `src/lib/apollo/client.ts` already routes it to graphql-ws (token in `connectionParams`, socket
  opens lazily on the first subscription). The three live ones (`transactionsChanged`,
  `summaryChanged`, `importProgress`) are already mounted once in `components/live-updates.tsx`;
  what each does to the cache is `lib/live/handlers.ts` (evict + refetch what is on screen, update
  the cached ImportJob, "import finished" toast). A socket reconnect refetches everything live
  (`onReconnect`), since events published while it was down are lost.
- **A string**: add the key to `en.json` AND `he.json` of the owning domain (shared UI strings:
  `packages/kernel/i18n/locales`), use `t('<domain>.<key>')`. `pnpm i18n:check` and
  `src/i18n-keys.test.ts` fail on a missing key.
- **A dialog / form**: `components/dialog.tsx` (`FormDialog`, `ConfirmDialog`, `Field`) on the native
  `<dialog>`; every create/edit/delete in settings uses it. Errors: `useErrorText()` maps an API
  error code (or an `UploadError`) to `<domain>.errors.<CODE>`.
- **A shadcn/ui component**: none is used yet; the pages are built from the Garden classes in
  `globals.css` (`.card .btn .input .tbl .dlg .toast ...`). If one earns it, run the shadcn CLI and
  keep its RTL (logical) variants. `src/lib/cn.ts` is the `cn` helper.
- **Pagination**: `transactions` is cached per `filter` and merged by cursor
  (`lib/apollo/cache.ts`, `connection.ts`); `fetchMore({ variables: { after } })` appends.

## Rules that are tested

- **Logical properties only** (`src/logical-properties.test.ts`): no `ml-/mr-/pl-/pr-/left-/right-/
text-left/rounded-l/border-r...` in TSX and no physical declarations in CSS. Use `ms-/me-/ps-/pe-/
start-/end-/text-start/rounded-s...`, and `inline-size`/`inset-inline-start` in CSS.
- **Coverage gate** (90/90/90/85): logic lives in `.ts` files and is gated. `.tsx` (UI) is not gated
  but has render tests where cheap; `proxy.ts` and `i18n/request.ts` need the Next/Clerk runtime
  and are excluded explicitly in `vitest.config.ts`.
- Tests are hermetic: jsdom, the fake demo link, no network, no Clerk, no API.

## End-to-end tests

`pnpm e2e` (root) runs Playwright (`apps/web/playwright.config.ts`, specs in `apps/web/e2e`), Chromium
only. One-time browser install: `pnpm --filter @hl/web exec playwright install chromium`. Traces and
the HTML report go to `$E2E_OUT` (default: the OS temp dir `hl-web-e2e`), never into the repo.

- **`demo` project** (`e2e/demo.spec.ts`): starts `next dev` on :3210 in demo mode itself (so don't run
  another `next dev` in `apps/web` at the same time: they share `.next`). No secrets, no API. Covers,
  in `en` and `he`: dashboard + month carousel, language switch (`dir=rtl`), theme, navigation,
  transactions (pagination, filter, inline + bulk categorize), import of a generated FAKE statement
  (progress, finished toast, error report, rollback), settings, and the mobile tab bar.
  `pnpm e2e --project=demo`; CI job `e2e` runs exactly that.
- **`full` project** (`e2e/full.spec.ts`): real sign-in with `@clerk/testing` (sign-in token for an
  existing user, no password) -> upload the fake statement -> rows in the ledger and on the dashboard
  -> rolls the import back. It **skips itself** (and says why) unless all of these are in the process
  environment (never in the repo): `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` of a Clerk
  **development** instance, and `E2E_CLERK_USER_EMAIL`, an existing user of that instance. It needs the
  stack already running (`pnpm dev:infra`, API, **worker**, web) at `E2E_BASE_URL` (default
  `http://localhost:3000`), with the API's `CORS_ORIGINS` / `CLERK_AUTHORIZED_PARTIES` allowing that
  origin and the web built with the same Clerk keys. It is not part of the CI `e2e` job (that would
  need Postgres, RabbitMQ, API and worker services plus those three secrets: add them as repository
  secrets and a job that starts the stack when that is wanted). Not run in this repo's verification:
  there were no Clerk dev keys to use.
- The statement is generated in `e2e/fixtures.ts` (nothing real, no files committed; `*.xlsx` is
  gitignored). Messages are looked up in the real catalogs (`e2e/catalogs.ts`), so copy changes
  don't break the specs.

## Notes

- Money is shown in whole ILS (design choice; the single-currency assumption is `DEFAULT_CURRENCY`
  in `src/lib/format.ts`). Stored and summed amounts keep their cents.
- Chart colours come from the Garden palette (`--c0..--c5`), not `Category.color`: the top five
  categories by spend plus "Other".
- `i18n/request.ts` reads the catalogs from `packages/` relative to the working directory (`apps/web`);
  T9.1 (web Docker image) must copy `packages/*/locales` or switch to build-time bundling.
