import { DEFAULT_API_URL } from './lib/apollo/client';

// Expo inlines `process.env.EXPO_PUBLIC_*` at bundle time, and only when written out in full.
export const API_URL = process.env.EXPO_PUBLIC_API_URL || DEFAULT_API_URL;
export const CLERK_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
