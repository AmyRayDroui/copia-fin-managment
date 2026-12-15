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
    },
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.int.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts only boots the Nest context (exercised by running the worker).
      exclude: ['src/**/*.test.ts', 'src/main.ts'],
      reporter: ['text-summary', 'lcov', 'json-summary'],
      reportsDirectory: 'coverage',
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
