import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';

// Integration tests: need Docker (testcontainers). A far-east timezone (UTC+14) makes any
// accidental local-time date handling shift a day, so the month-boundary tests would catch it.
export default defineConfig({
  // Same graphql CJS/ESM pin as vitest.config.ts (the realtime int test boots the whole app).
  resolve: {
    alias: [
      {
        find: /^graphql$/,
        replacement: createRequire(import.meta.url).resolve('graphql'),
      },
    ],
  },
  test: {
    include: ['src/**/*.int.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: {
      TZ: 'Pacific/Kiritimati',
      // The fake provider is opt-in (the app defaults to Clerk); a throwaway secret for tests only.
      AUTH_PROVIDER: 'fake',
      FAKE_AUTH_SECRET: 'test-only-fake-auth-secret-not-used-anywhere-else',
    },
  },
});
