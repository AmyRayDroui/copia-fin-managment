import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { bearerToken, type AuthTenant } from './auth.js';
import { IdentityService } from './identity.service.js';

type GqlContext = {
  req?: { headers?: Record<string, unknown> };
  tenant?: AuthTenant;
};

/**
 * Global and soft: a valid bearer token puts `tenant` on the GraphQL context (where kernel's
 * TenantGuard / @Tenant() read it); a bad token fails with UNAUTHENTICATED; no token passes
 * through, so public operations work and protected ones are stopped by TenantGuard.
 * Over WS the tenant is already set at connect time.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType<string>() !== 'graphql') return true;
    const gql = GqlExecutionContext.create(ctx).getContext<GqlContext>();
    if (gql.tenant) return true;
    const token = bearerToken(gql.req?.headers?.['authorization']);
    if (token !== undefined)
      gql.tenant = await this.identity.authenticate(token);
    return true;
  }
}
