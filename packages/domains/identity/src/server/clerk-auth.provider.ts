import { verifyToken } from '@clerk/backend';
import { AuthProvider } from './auth.js';

export interface ClerkConfig {
  /**
   * PEM public key (Clerk dashboard -> API keys -> JWT public key): verification is networkless.
   * May hold several PEMs back to back, so one API trusts e.g. the dev and the production instance.
   */
  jwtKey: string;
  /**
   * Allowed `azp` values (the frontend origins). Applies to tokens that carry an `azp`; one without
   * (native Expo sessions have no browser origin) is not checked against it.
   */
  authorizedParties?: string[];
  audience?: string[];
}

/** Whether the (not yet verified) token payload has an `azp` claim. */
function hasAzp(token: string): boolean {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(),
    ) as { azp?: unknown };
    return payload.azp !== undefined;
  } catch {
    return false;
  }
}

export class ClerkAuthProvider extends AuthProvider {
  private readonly keys: string[];

  constructor(private readonly config: ClerkConfig) {
    super();
    const pems = config.jwtKey.match(
      /-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/g,
    );
    this.keys = pems ?? [config.jwtKey];
  }

  async verify(token: string): Promise<{ externalId: string }> {
    const withoutAzpCheck = { ...this.config, authorizedParties: undefined };
    // The signature is still verified below: this only decides whether the origin allow-list applies.
    const options = hasAzp(token) ? this.config : withoutAzpCheck;
    let lastError: unknown;
    for (const jwtKey of this.keys) {
      try {
        const claims = await verifyToken(token, { ...options, jwtKey });
        if (!claims.sub) throw new Error('Token has no sub');
        return { externalId: claims.sub };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }
}
