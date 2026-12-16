'use client';

import { createContext, useContext } from 'react';
import type { UploadFn } from '../features/ingestion/lib/upload';

/** Whether a Clerk session exists (always true in dev-only demo mode). */
export const SessionContext = createContext({ signedIn: false });
export const useSession = () => useContext(SessionContext);

/** Uploads a statement to the API (`POST /imports`); the dev-only demo mode swaps in a stub. */
export const UploadContext = createContext<UploadFn>(async () => {
  throw new Error('No upload provider');
});
export const useUpload = () => useContext(UploadContext);
