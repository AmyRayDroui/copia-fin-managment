import { UploadError, type UploadFn } from '@hl/ingestion/client';
import { createContext, useContext } from 'react';

/** Whether a user is signed in (always true in the dev-only demo mode) and how to sign out. */
export interface Session {
  signedIn: boolean;
  signOut(): Promise<void>;
  /** Sends a statement to the API, as the signed-in user. */
  upload: UploadFn;
  /** False in the dev-only demo mode, where there is nobody to sign out. */
  canSignOut?: boolean;
}

export const SessionContext = createContext<Session>({
  signedIn: false,
  signOut: async () => {},
  upload: () => Promise.reject(new UploadError('UPLOAD_FAILED')),
});
export const useSession = () => useContext(SessionContext);
