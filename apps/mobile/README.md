# @hl/mobile

Expo (SDK 58, React Native 0.88, expo-router) app: dashboard, transactions, settings. Composition
only, like `apps/web`: the typed GraphQL documents come from the domains' `src/client` (through
`@hl/graphql`), the strings from the domains' `locales/` (the very same catalogs the web app reads,
plus `locales/` here for mobile-only text, checked for en/he parity by `pnpm i18n:check`).

## Run

Install and build the workspace packages once (the app consumes `@hl/*` from their `dist`, like web):

```sh
pnpm install
pnpm turbo run build --filter=@hl/mobile^...
```

### Demo mode: no backend, no keys

```sh
pnpm mobile:demo            # = EXPO_PUBLIC_HL_DEMO=1 expo start
```

Signed in on an in-memory fake API (`packages/demo`, shared with web: summaries, budgets, paginated transactions,
re-categorizing, and the live events that follow it). Press `i` (iOS simulator), `a` (Android
emulator) or scan the QR code with Expo Go. Fake data only (SPEC §13). It is guarded by `__DEV__` and
the flag, written so Metro drops the branch: a production bundle contains none of it (verified by
searching the exported bundle for the demo strings).

### Real mode

1. API: `pnpm dev:infra && pnpm db:seed`, then `pnpm --filter @hl/api dev` with `AUTH_PROVIDER=clerk`
   and the Clerk keys (see the root `.env.example`).
2. Clerk dashboard (same **development** instance as web): enable **Email address** and **Password**
   under User & authentication. The app signs in with email + password; on a new device Clerk may
   require an emailed code (Client Trust), which the app handles. Other second factors are not
   supported yet.
3. Set the variables below, then `pnpm mobile` and open it in Expo Go, a development build or a
   simulator.

| Variable                            | Meaning                                                                                                                           |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_URL`               | API base URL; the app appends `/graphql` (HTTP) and uses `ws(s)://.../graphql` for subscriptions. Default `http://localhost:4000` |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key (public). Falls back to `CLERK_PUBLISHABLE_KEY`                                                             |
| `EXPO_PUBLIC_HL_DEMO`               | `1` = demo mode (dev only)                                                                                                        |

`localhost` is the phone itself: on a real device use your computer's LAN address
(`http://192.168.1.20:4000`), on the Android emulator `http://10.0.2.2:4000`.

**Env loading.** Expo only inlines `EXPO_PUBLIC_*` from the app's own environment, but this repo keeps
one root `.env`. `app.config.ts` reads `../../.env` and copies just those three keys (and
`CLERK_PUBLISHABLE_KEY` as the Clerk key fallback) into the process environment, silently, never
overriding values already set. Edit the root `.env` and restart `expo start` (add `--clear` after
changing a value, Metro caches inlined variables).

### API-side settings for the phone

- **`CLERK_AUTHORIZED_PARTIES`** keeps listing only browser origins (`http://localhost:3000`). Native
  session tokens carry no `azp` claim, and `ClerkAuthProvider` skips the allow-list for a token that
  has none (everything else, signature, expiry, audience, is still enforced; a token that does have an
  `azp` must still be on the list). Nothing to add for mobile.
- **CORS** is browser-only; React Native's `fetch` and WebSocket ignore it.

## Language and right-to-left

Languages are `en` and `he` (RTL). The device language is the default (`expo-localization`); the
choice in Settings is stored in AsyncStorage and saved to the profile (`updateLocale`). React Native
fixes the layout direction at launch, so switching to or from Hebrew shows a "restart needed" prompt,
then `I18nManager.forceRTL(...)` + `Updates.reloadAsync()` (`src/platform/direction.ts`). A device whose
language is Hebrew restarts once on first launch to get RTL.

- Expo Go supports `forceRTL` + reload. Development builds cannot call `Updates.reloadAsync()`, so the
  app falls back to a JS reload (`DevSettings.reload()`).
- Styles are logical (`marginStart`, `paddingEnd`, `start`/`end`, `flexDirection: 'row'`), never
  `left`/`right`/`textAlign: 'left'`. `src/logical-properties.test.ts` fails on any; end a line with
  `// rtl-ok: <reason>` for the rare truly physical case.
- Messages are ICU (i18next + `i18next-icu`). Hermes may lack `Intl.PluralRules`; a small fallback for
  `en`/`he` is installed when it is missing (`src/lib/i18n/locale.ts`). Number and date formatting use
  `Intl.NumberFormat` / `DateTimeFormat` basics only.

## Import and reminders

**Import** (from Transactions) uses the phone's file picker (`expo-document-picker`) and the same upload
and checks as the web app (`@hl/ingestion/client`). The app's copy of the statement is deleted once it
was sent, replaced or the screen closes.

**Bill reminders** (Settings) are local notifications that the phone schedules for itself
(`expo-notifications`): at 9:00 the chosen number of days before, and once more when a bill is 3 days
late. No push service, no token, nothing leaves the phone. They show the bill's name, never the amount.

- Off by default; the permission is asked for when someone turns them on. The choice belongs to the
  phone, not to the household.
- The schedule follows the bills whenever the app is open (`features/bills/lib/reminders.ts`). A bill paid
  or changed elsewhere is noticed the next time the app is opened, so a reminder can be out of date.
- Android may deliver them some minutes late: exact alarms need a permission of their own.
- `app.config.ts` turns remote notifications off. Otherwise the iOS app would ask for the push
  entitlement, which needs a paid Apple developer account.
- Both packages are native: an existing development build has to be built again.

## Live updates

While the app is in the foreground (`AppState` `active`), the controller
(`src/lib/live/controller.ts`, plain TypeScript) opens the live subscriptions (transactions, summary,
bills, import progress) over graphql-ws (token in `connectionParams`); on `background` it disposes them, and the
lazy socket closes with the last one. Coming back refetches what is on screen (events published
meanwhile were missed). `inactive` (iOS app switcher) changes nothing.

## Layout

```
app/                expo-router routes: _layout (providers, auth gate), sign-in, (tabs)/index|transactions|…, import
src/features/<d>/   components/ (tsx) + lib/ (pure ts), per domain
src/lib/            Apollo client + cache policy, live controller/handlers, i18n, theme, prefs, formatting
src/platform/       the only .ts files that import React Native / Expo (excluded from coverage)
src/demo/           switches demo mode on (the fake API is `packages/demo`)
locales/            mobile-only strings (namespace `mobile`)
```

Metro (`metro.config.js`) watches the workspace root and resolves hoisted modules (`nodeLinker:
hoisted`); `@hl/*` resolve through their `exports` map to `dist`, and the catalogs through
`@hl/<pkg>/locales/<locale>.json`.

## Versions

Expo SDK 58 (`expo` 58.1.3, `expo-router` 58.1.0, `expo-updates` 58.0.23: one patch behind the SDK's
expected versions because the newest patches were inside the repo's `minimumReleaseAge` window; bump
them with `npx expo install --check` once they age out). React is **19.3.1**, not the SDK's 19.3.0: the
web app uses 19.3.1 and the `nodeLinker: hoisted` workspace can hold only one React for the packages
both apps share (Apollo, Clerk). React Native 0.88 declares `react: ^19.3.0` and does not check the
exact version at runtime; `expo-doctor` reports the patch difference.

## Checks

```sh
pnpm turbo run typecheck lint test --filter=@hl/mobile     # unit tests: node, hermetic, coverage gate 90/90/90/85 on .ts
pnpm turbo run bundle --filter=@hl/mobile                  # expo export for iOS + Android (also a CI step)
cd apps/mobile && npx expo-doctor
```

`.tsx` is presentation and not covered by the gate; no component render tests (no
`@testing-library/react-native` setup) and the UI has not been exercised on a device by these checks.

## Production builds (EAS)

The app is not hosted on the server: ship it with EAS Build / dev builds pointing at the production API.
Set `EXPO_PUBLIC_API_URL=https://<your domain>` and the **production** Clerk instance's publishable key
as EAS environment variables; they are inlined at build time. Replace the placeholder identifiers in
`app.config.ts` (`app.homeledger.mobile`) and add icons/splash assets.
