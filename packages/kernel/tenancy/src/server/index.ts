import {
  createParamDecorator,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import type { TenantContext } from '../shared/index.js';

export type { TenantContext };

type WithTenant = { tenant?: TenantContext };

/** The tenant is placed on the request context (GraphQL context or HTTP request) by whatever authenticates. */
function tenantFrom(ctx: ExecutionContext): TenantContext | undefined {
  const holder =
    ctx.getType<string>() === 'graphql'
      ? GqlExecutionContext.create(ctx).getContext<WithTenant>()
      : ctx.switchToHttp().getRequest<WithTenant>();
  return holder.tenant;
}

@Injectable()
export class TenantGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    if (!tenantFrom(ctx)?.householdId)
      throw new UnauthorizedException('No tenant in context');
    return true;
  }
}

/** Resolver parameter: the current TenantContext. */
export const Tenant = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): TenantContext => {
    const tenant = tenantFrom(ctx);
    if (!tenant) throw new UnauthorizedException('No tenant in context');
    return tenant;
  },
);

/** Adds `householdId` to a filter. It comes only from the context; any householdId in `where` is dropped. */
export function scoped<W extends { householdId?: never }>(
  tenant: TenantContext,
  where?: W,
): Omit<W, 'householdId'> & { householdId: string } {
  const rest: Record<string, unknown> = { ...where };
  delete rest.householdId;
  return { ...rest, householdId: tenant.householdId } as ReturnType<
    typeof scoped<W>
  >;
}

/**
 * Cross-tenant test harness for other packages' tests: `seed` creates data for a tenant,
 * `list` reads through the code under test as that tenant. Throws if a tenant sees another's rows
 * or sees nothing of its own.
 */
export async function assertTenantIsolation(opts: {
  tenants?: [TenantContext, TenantContext];
  seed: (tenant: TenantContext) => Promise<void>;
  list: (tenant: TenantContext) => Promise<{ householdId: string }[]>;
}): Promise<void> {
  const tenants = opts.tenants ?? [
    { householdId: 'tenant-a' },
    { householdId: 'tenant-b' },
  ];
  for (const t of tenants) await opts.seed(t);
  for (const t of tenants) {
    const rows = await opts.list(t);
    if (rows.length === 0)
      throw new Error(
        `Isolation harness: ${t.householdId} sees none of its own rows`,
      );
    const leaked = rows.filter((r) => r.householdId !== t.householdId);
    if (leaked.length > 0) {
      throw new Error(
        `Tenant leak: ${t.householdId} saw rows of ${leaked[0]!.householdId}`,
      );
    }
  }
}
