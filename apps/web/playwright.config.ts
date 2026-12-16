import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Two modes (see README "End-to-end tests"):
 *  - `demo`: dev-only demo mode (NEXT_PUBLIC_HL_DEMO=1): fake in-memory API, no Clerk, no secrets.
 *    Playwright starts the web server itself. Runs locally and in CI.
 *  - `full`: real Clerk sign-in (@clerk/testing) against a running stack (web + API + worker +
 *    Postgres + RabbitMQ). Skips itself unless the Clerk keys and a test user are in the environment.
 */
const DEMO_PORT = 3210;
// Traces, screenshots and the HTML report stay out of the repo (CI sets E2E_OUT to upload them).
const OUT = process.env['E2E_OUT'] ?? join(tmpdir(), 'hl-web-e2e');

export default defineConfig({
  testDir: './e2e',
  outputDir: join(OUT, 'results'),
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  workers: process.env['CI'] ? 2 : undefined,
  reporter: process.env['CI']
    ? [['list'], ['html', { open: 'never', outputFolder: join(OUT, 'report') }]]
    : [['list']],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    {
      name: 'demo',
      testMatch: 'demo.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${DEMO_PORT}`,
      },
    },
    // Fetches the Clerk testing token once for the `full` project.
    { name: 'clerk-setup', testMatch: 'clerk.setup.ts' },
    {
      name: 'full',
      testMatch: 'full.spec.ts',
      dependencies: ['clerk-setup'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:3000',
      },
    },
  ],
  webServer: {
    // Demo mode only exists in `next dev` (NODE_ENV !== 'production'), so this is the dev server.
    command: `pnpm exec next dev -p ${DEMO_PORT}`,
    url: `http://localhost:${DEMO_PORT}`,
    env: { NEXT_PUBLIC_HL_DEMO: '1', NEXT_TELEMETRY_DISABLED: '1' },
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
