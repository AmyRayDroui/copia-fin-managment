import { defineConfig } from 'vitest/config';

// Unit + component tests, hermetic (jsdom, no network, no Clerk, no API).
// Convention that drives the coverage gate: logic lives in `.ts` files and is gated at
// 90/90/90/85; `.tsx` files are presentation (components have render tests where cheap but are
// not gated), and routes/boilerplate are excluded explicitly below.
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // jsdom render tests with userEvent typing run 3-5 s on shared CI runners; 5 s default flakes
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.test.tsx',
        // Next.js wiring that needs the framework/Clerk runtime: covered by the build + the T7.9 e2e.
        'src/proxy.ts',
        'src/i18n/request.ts',
      ],
      reporter: ['text-summary', 'lcov', 'json-summary'],
      reportsDirectory: 'coverage',
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
