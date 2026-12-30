import type { ExpoConfig } from 'expo/config';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

// One `.env` at the repo root, like apps/api and apps/web. Expo only inlines EXPO_PUBLIC_* from the
// app's own environment, so copy the few public keys the app needs from the root file (values already
// in the process environment win). Nothing is logged, and secrets in that file are never copied.
const rootEnv = resolve(__dirname, '../../.env');
if (existsSync(rootEnv)) {
  const parsed = parseEnv(readFileSync(rootEnv, 'utf8'));
  for (const key of [
    'EXPO_PUBLIC_API_URL',
    'EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY',
    'EXPO_PUBLIC_HL_DEMO',
  ]) {
    if (process.env[key] === undefined && parsed[key] !== undefined)
      process.env[key] = parsed[key];
  }
  // The root file names the (public) Clerk key CLERK_PUBLISHABLE_KEY for the web app too.
  if (
    !process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    parsed.CLERK_PUBLISHABLE_KEY
  )
    process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY =
      parsed.CLERK_PUBLISHABLE_KEY;
}

const config: ExpoConfig = {
  name: 'HomeLedger',
  slug: 'homeledger',
  scheme: 'homeledger',
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  ios: { bundleIdentifier: 'app.homeledger.mobile', supportsTablet: true },
  android: { package: 'app.homeledger.mobile' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-localization', { supportedLocales: ['en', 'he'] }],
    'expo-font',
    // Reminders are scheduled on the phone itself. Without this the iOS app would ask for the push
    // entitlement, which needs a paid Apple developer account.
    ['expo-notifications', { enableRemoteNotifications: false }],
  ],
  experiments: { typedRoutes: true },
};

export default config;
