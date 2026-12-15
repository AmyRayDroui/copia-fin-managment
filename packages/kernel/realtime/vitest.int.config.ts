import { defineConfig } from 'vitest/config';

// Integration tests: need Docker (testcontainers).
export default defineConfig({
  test: {
    include: ['src/**/*.int.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
