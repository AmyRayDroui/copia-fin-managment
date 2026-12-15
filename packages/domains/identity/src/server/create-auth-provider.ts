import { AuthProvider } from './auth.js';
import { ClerkAuthProvider, type ClerkConfig } from './clerk-auth.provider.js';
import { FakeAuthProvider } from './fake-auth.provider.js';

export interface AuthConfig {
  nodeEnv: string;
  /** Defaults to `clerk` in production and `fake` everywhere else. */
  provider?: 'fake' | 'clerk';
  fakeSecret?: string;
  clerk?: Partial<ClerkConfig>;
}

export function createAuthProvider(config: AuthConfig): AuthProvider {
  const provider =
    config.provider ?? (config.nodeEnv === 'production' ? 'clerk' : 'fake');
  if (provider === 'fake') {
    if (!config.fakeSecret)
      throw new Error(
        'FAKE_AUTH_SECRET is required for the fake auth provider',
      );
    return new FakeAuthProvider(config.fakeSecret, config.nodeEnv);
  }
  const { jwtKey, ...rest } = config.clerk ?? {};
  if (!jwtKey) throw new Error('CLERK_JWT_KEY is required for Clerk auth');
  // PEMs pasted into a one-line env var carry literal "\n".
  return new ClerkAuthProvider({
    ...rest,
    jwtKey: jwtKey.replace(/\\n/g, '\n'),
  });
}
