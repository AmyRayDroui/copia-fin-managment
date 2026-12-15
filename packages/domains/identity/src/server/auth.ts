import type { TenantContext } from '@hl/tenancy';
import { GraphQLError } from 'graphql';

/** Port: turns a bearer token into the provider's stable user id (Clerk `sub`). Throws if invalid. */
export abstract class AuthProvider {
  abstract verify(token: string): Promise<{ externalId: string }>;
}

/** What authentication puts on the request context as `tenant`. */
export interface AuthTenant extends TenantContext {
  userId: string;
}

export const unauthenticated = () =>
  new GraphQLError('Unauthenticated', {
    extensions: { code: 'UNAUTHENTICATED' },
  });

/** `Bearer <token>` header value -> token; undefined when there is no header, '' when malformed. */
export function bearerToken(header: unknown): string | undefined {
  if (typeof header !== 'string') return undefined;
  return /^Bearer (\S+)$/i.exec(header)?.[1] ?? '';
}
