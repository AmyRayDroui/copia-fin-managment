import { defineConfig } from 'vitest/config';

// Hermetic unit tests (node: no device, no network, no Clerk, no API). Convention that drives the
// coverage gate, as in the web app: logic lives in plain `.ts` files (no React Native imports) and
// is gated at 90/90/90/85; `.tsx` files are presentation and are not gated.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        // Wiring that imports React Native / Expo / build-time globals: only a device runs it.
        'src/platform/**',
        'src/config.ts',
        'src/demo/enabled.ts',
        'src/lib/use-error-text.ts',
      ],
      reporter: ['text-summary', 'lcov', 'json-summary'],
      reportsDirectory: 'coverage',
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
