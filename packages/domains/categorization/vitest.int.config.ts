import { defineConfig } from 'vitest/config';

// Integration tests: need Docker (testcontainers).
export default defineConfig({ test: { include: ['src/**/*.int.test.ts'] } });
