import { verifyToken } from '@clerk/backend';
import { AuthProvider } from './auth.js';

export interface ClerkConfig {
  /** PEM public key (Clerk dashboard -> API keys -> JWT public key): verification is networkless. */
  jwtKey: string;
  /** Allowed `azp` values (the frontend origins). */
  authorizedParties?: string[];
  audience?: string[];
}

export class ClerkAuthProvider extends AuthProvider {
  constructor(private readonly config: ClerkConfig) {
    super();
  }

  async verify(token: string): Promise<{ externalId: string }> {
    const claims = await verifyToken(token, this.config);
    if (!claims.sub) throw new Error('Token has no sub');
    return { externalId: claims.sub };
  }
}
