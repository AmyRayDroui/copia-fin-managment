import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';

// Unit tests only: integration tests (*.int.test.ts) run via vitest.int.config.ts.
export default defineConfig({
  // graphql ships CJS (main) and ESM (module). Node loads CJS, vite would pick ESM, and the
  // two copies fail each other's instanceof checks, so pin vite to the CJS entry too.
  resolve: {
    alias: [
      {
        find: /^graphql$/,
        replacement: createRequire(import.meta.url).resolve('graphql'),
      },
    ],
  },
  test: {
    // Read when AppModule is imported. The database is never contacted by unit tests (lazy connect).
    env: {
      LOG_LEVEL: 'silent',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:1/unused',
      // The fake provider is opt-in (the app defaults to Clerk); a throwaway secret for tests only.
      AUTH_PROVIDER: 'fake',
      FAKE_AUTH_SECRET: 'test-only-fake-auth-secret-not-used-anywhere-else',
    },
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.int.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // seed.ts is the dev-only DB runner (exercised by `pnpm db:seed`); its logic lives in seed-data.ts.
      exclude: ['src/**/*.test.ts', 'src/client/index.ts', 'src/seed.ts'],
      reporter: ['text-summary', 'lcov', 'json-summary'],
      reportsDirectory: 'coverage',
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
