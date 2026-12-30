import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';

// prisma-ledger.repository.ts is covered by the integration test (real Postgres).
// Unit tests only: integration tests (*.int.test.ts) run via vitest.int.config.ts.
export default defineConfig({
  // graphql ships CJS and ESM; Nest loads the CJS one, so pin vite to it (else instanceof checks fail).
  resolve: {
    alias: [
      {
        find: /^graphql$/,
        replacement: createRequire(import.meta.url).resolve('graphql'),
      },
    ],
  },
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.int.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/client/index.ts',
        'src/server/prisma-balances.repository.ts',
        'src/server/prisma-ledger.repository.ts',
        'src/server/prisma-suggestions.repository.ts',
      ],
      reporter: ['text-summary', 'lcov', 'json-summary'],
      reportsDirectory: 'coverage',
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
