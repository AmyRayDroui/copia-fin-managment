import { loadEnvConfig } from '@next/env';
import createNextIntlPlugin from 'next-intl/plugin';
import type { NextConfig } from 'next';
import { resolve } from 'node:path';

// One `.env` at the repo root (like apps/api); variables already in the process environment win.
// forceReload: Next has already loaded (and cached) apps/web's own env by the time this file runs,
// so without it the root `.env` is silently skipped.
loadEnvConfig(
  resolve(process.cwd(), '../..'),
  process.env.NODE_ENV !== 'production',
  undefined,
  true,
);

// The root `.env.example` names the Clerk key CLERK_PUBLISHABLE_KEY; the browser needs NEXT_PUBLIC_.
// (Assigning an undefined value to process.env would store the string "undefined".)
if (process.env.CLERK_PUBLISHABLE_KEY)
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||=
    process.env.CLERK_PUBLISHABLE_KEY;

// A Vercel production build must never ship the placeholder key or the localhost API default.
if (process.env.VERCEL_ENV === 'production') {
  for (const name of [
    'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY',
    'NEXT_PUBLIC_API_URL',
  ])
    if (!process.env[name])
      throw new Error(`${name} must be set in Vercel for production builds`);
}

// Placeholders so CI (and anyone without Clerk keys) can build and render without contacting Clerk.
// Format check only: `pk_test_` + base64("<frontend-api-host>$"). Sign-in cannot work with these;
// real deployments must provide real keys at BUILD time (NEXT_PUBLIC_* is inlined). See README.
process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||=
  'pk_test_' +
  Buffer.from('placeholder.clerk.accounts.dev$').toString('base64');
process.env.CLERK_SECRET_KEY ||= 'sk_test_placeholder';

// Clerk's UI is hosted here (app/sign-in, app/sign-up), not on Clerk's Account Portal.
process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL ||= '/sign-in';
process.env.NEXT_PUBLIC_CLERK_SIGN_UP_URL ||= '/sign-up';

const config: NextConfig = {
  reactStrictMode: true,
  // Deployed on Vercel; the trace root is the monorepo root so the workspace packages (@hl/*) ship.
  outputFileTracingRoot: resolve(process.cwd(), '../..'),
  // Don't let `next dev` write AGENTS.md files into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
  env: {
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    NEXT_PUBLIC_CLERK_SIGN_IN_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL,
    NEXT_PUBLIC_CLERK_SIGN_UP_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_UP_URL,
  },
};

export default createNextIntlPlugin('./src/i18n/request.ts')(config);
