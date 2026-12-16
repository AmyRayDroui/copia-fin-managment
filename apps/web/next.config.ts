import { loadEnvConfig } from '@next/env';
import createNextIntlPlugin from 'next-intl/plugin';
import type { NextConfig } from 'next';
import { resolve } from 'node:path';

// One `.env` at the repo root (like apps/api); variables already in the process environment win.
loadEnvConfig(
  resolve(process.cwd(), '../..'),
  process.env.NODE_ENV !== 'production',
);

// The root `.env.example` names the Clerk key CLERK_PUBLISHABLE_KEY; the browser needs NEXT_PUBLIC_.
process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||=
  process.env.CLERK_PUBLISHABLE_KEY;

// Placeholders so CI (and anyone without Clerk keys) can build and render without contacting Clerk.
// Format check only: `pk_test_` + base64("<frontend-api-host>$"). Sign-in cannot work with these;
// real deployments must provide real keys at BUILD time (NEXT_PUBLIC_* is inlined). See README.
process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||=
  'pk_test_' +
  Buffer.from('placeholder.clerk.accounts.dev$').toString('base64');
process.env.CLERK_SECRET_KEY ||= 'sk_test_placeholder';

const config: NextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  },
};

export default createNextIntlPlugin('./src/i18n/request.ts')(config);
