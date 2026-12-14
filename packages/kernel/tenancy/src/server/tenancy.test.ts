import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';
import { assertTenantIsolation, scoped, Tenant, TenantGuard } from './index.js';

const http = (req: object) =>
  ({
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req }),
  }) as unknown as ExecutionContext;

const gql = (context: object) =>
  ({
    getType: () => 'graphql',
    getClass: () => Object,
    getHandler: () => () => {},
    getArgs: () => [{}, {}, context, {}],
    getArgByIndex: (i: number) => [{}, {}, context, {}][i],
  }) as unknown as ExecutionContext;

/** Pulls the factory out of a createParamDecorator decorator. */
function tenantFactory(): (data: unknown, ctx: ExecutionContext) => unknown {
  class C {
    m() {}
  }
  Tenant()(C.prototype, 'm', 0);
  const meta = Reflect.getMetadata(ROUTE_ARGS_METADATA, C, 'm') as Record<
    string,
    { factory: (d: unknown, c: ExecutionContext) => unknown }
  >;
  return Object.values(meta)[0]!.factory;
}

describe('TenantGuard', () => {
  const guard = new TenantGuard();

  it('allows http and graphql contexts that carry a tenant', () => {
    expect(guard.canActivate(http({ tenant: { householdId: 'h1' } }))).toBe(
      true,
    );
    expect(guard.canActivate(gql({ tenant: { householdId: 'h1' } }))).toBe(
      true,
    );
  });

  it.each([
    ['no tenant', {}],
    ['null tenant', { tenant: null }],
    ['tenant without householdId', { tenant: {} }],
    ['empty householdId', { tenant: { householdId: '' } }],
  ])('rejects %s', (_, ctx) => {
    expect(() => guard.canActivate(http(ctx))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(gql(ctx))).toThrow(UnauthorizedException);
  });
});

describe('Tenant decorator', () => {
  const factory = tenantFactory();

  it('returns the tenant from http and graphql contexts', () => {
    const tenant = { householdId: 'h1' };
    expect(factory(undefined, http({ tenant }))).toBe(tenant);
    expect(factory(undefined, gql({ tenant }))).toBe(tenant);
  });

  it('throws Unauthorized without a tenant', () => {
    expect(() => factory(undefined, http({}))).toThrow(UnauthorizedException);
    expect(() => factory(undefined, gql({}))).toThrow('No tenant in context');
  });
});

describe('scoped', () => {
  const tenant = { householdId: 'h1' };

  it('works without a filter', () => {
    expect(scoped(tenant)).toEqual({ householdId: 'h1' });
  });

  it('keeps other filter fields', () => {
    // householdId: undefined is needed to satisfy scoped's weak-type constraint (see report)
    const where = { name: 'x', n: 2, householdId: undefined };
    expect(scoped(tenant, where)).toEqual({
      name: 'x',
      n: 2,
      householdId: 'h1',
    });
  });

  it('overrides hostile householdId values of any type', () => {
    for (const evil of [
      'other',
      undefined,
      null,
      { in: ['a', 'b'] },
      ['a'],
      0,
    ]) {
      const where = { householdId: evil, name: 'x' } as never;
      expect(scoped(tenant, where)).toEqual({ name: 'x', householdId: 'h1' });
    }
  });

  it('beats an OR/NOT style filter trying to widen scope', () => {
    const where = { OR: [{ householdId: 'other' }] } as never;
    const out = scoped(tenant, where) as Record<string, unknown>;
    expect(out.householdId).toBe('h1');
  });

  it('does not mutate its input', () => {
    const where = { householdId: 'evil', name: 'x' } as never;
    scoped(tenant, where);
    expect(where).toEqual({ householdId: 'evil', name: 'x' });
  });

  it('is not poisoned by a __proto__ key from parsed JSON', () => {
    const where = JSON.parse('{"__proto__":{"householdId":"evil"},"a":1}');
    const out = scoped(tenant, where);
    expect(out.householdId).toBe('h1');
    expect(({} as Record<string, unknown>).householdId).toBeUndefined();
  });
});

describe('assertTenantIsolation', () => {
  const makeStore = () => {
    const rows: { householdId: string }[] = [];
    return {
      rows,
      seed: async (t: { householdId: string }) =>
        void rows.push({ householdId: t.householdId }),
    };
  };

  it('passes for scoped reads and fails for a leaky one', async () => {
    const { rows, seed } = makeStore();
    await assertTenantIsolation({
      seed,
      list: async (t) =>
        rows.filter((r) => r.householdId === scoped(t).householdId),
    });
    rows.length = 0;
    await expect(
      assertTenantIsolation({ seed, list: async () => rows }),
    ).rejects.toThrow(/Tenant leak: tenant-a saw rows of tenant-b/);
  });

  it('fails when a tenant sees none of its own rows', async () => {
    const { seed } = makeStore();
    await expect(
      assertTenantIsolation({ seed, list: async () => [] }),
    ).rejects.toThrow('tenant-a sees none of its own rows');
  });

  it('seeds both tenants before listing, and honours custom tenants', async () => {
    const { rows, seed } = makeStore();
    const seen: number[] = [];
    await assertTenantIsolation({
      tenants: [{ householdId: 'x' }, { householdId: 'y' }],
      seed,
      list: async (t) => {
        seen.push(rows.length);
        return rows.filter((r) => r.householdId === t.householdId);
      },
    });
    expect(seen).toEqual([2, 2]);
    expect(rows.map((r) => r.householdId)).toEqual(['x', 'y']);
  });
});
