import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { assertTenantIsolation, scoped, TenantGuard } from './index.js';

const http = (req: object) =>
  ({
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req }),
  }) as unknown as ExecutionContext;

describe('tenancy', () => {
  it('guard requires a tenant on the context', () => {
    const guard = new TenantGuard();
    expect(guard.canActivate(http({ tenant: { householdId: 'h1' } }))).toBe(
      true,
    );
    expect(() => guard.canActivate(http({}))).toThrow();
  });

  it('scoped takes householdId from context only', () => {
    const args = { householdId: 'evil', name: 'x' };
    // @ts-expect-error householdId in args is rejected by the type
    const bad = scoped({ householdId: 'h1' }, args);
    expect(bad).toEqual({ name: 'x', householdId: 'h1' });
  });

  it('harness passes for scoped reads and fails for a leaky one', async () => {
    const rows: { householdId: string }[] = [];
    const seed = async (t: { householdId: string }) =>
      void rows.push({ householdId: t.householdId });
    await assertTenantIsolation({
      seed,
      list: async (t) =>
        rows.filter((r) => r.householdId === scoped(t).householdId),
    });
    rows.length = 0;
    await expect(
      assertTenantIsolation({ seed, list: async () => rows }),
    ).rejects.toThrow(/leak/);
  });
});
