'use client';

import { createContext, useContext } from 'react';

/** Whether a Clerk session exists (always true in dev-only demo mode). */
export const SessionContext = createContext({ signedIn: false });
export const useSession = () => useContext(SessionContext);
