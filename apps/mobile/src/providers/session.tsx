import { createContext, useContext } from 'react';

/** Whether a user is signed in (always true in the dev-only demo mode) and how to sign out. */
export interface Session {
  signedIn: boolean;
  signOut(): Promise<void>;
  /** False in the dev-only demo mode, where there is nobody to sign out. */
  canSignOut?: boolean;
}

export const SessionContext = createContext<Session>({
  signedIn: false,
  signOut: async () => {},
});
export const useSession = () => useContext(SessionContext);
