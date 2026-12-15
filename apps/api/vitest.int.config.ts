import { defineConfig } from 'vitest/config';

// Integration tests: need Docker (testcontainers). A far-east timezone (UTC+14) makes any
// accidental local-time date handling shift a day, so the month-boundary tests would catch it.
export default defineConfig({
  test: {
    include: ['src/**/*.int.test.ts'],
    env: { TZ: 'Pacific/Kiritimati' },
  },
});
