/**
 * What the `full` project needs in the process environment (never in the repo):
 *  CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY   a Clerk DEVELOPMENT instance's keys
 *  E2E_CLERK_USER_EMAIL                      an existing user of that instance (signed in through a
 *                                            sign-in token, so no password is needed)
 * Optional: E2E_BASE_URL (default http://localhost:3000), the running web app.
 */
const REQUIRED = [
  'CLERK_PUBLISHABLE_KEY',
  'CLERK_SECRET_KEY',
  'E2E_CLERK_USER_EMAIL',
] as const;

export function fullModeEnv() {
  const missing = REQUIRED.filter((name) => !process.env[name]);
  return {
    ready: missing.length === 0,
    reason: `Full e2e needs ${REQUIRED.join(', ')} in the environment (missing: ${missing.join(', ')}).`,
    email: process.env['E2E_CLERK_USER_EMAIL'] ?? '',
  };
}
