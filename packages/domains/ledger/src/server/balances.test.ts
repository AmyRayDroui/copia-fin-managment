import type { AccountsService } from '@hl/accounts/server';
import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import type {
  AccountBalanceOn,
  BalancesRepository,
  RecordedCheck,
} from './balances.repository.js';
import { BalancesResolver } from './balances.resolver.js';
import { BalancesService } from './balances.service.js';

const A = { householdId: 'hh-a' };
const code = (c: string) => ({ extensions: { code: c } });
const setup = (known: AccountBalanceOn[], checks: RecordedCheck[] = []) => {
  const repo = {
    on: vi.fn(async (_hh: string, days: string[]) =>
      known.filter((k) => days.includes(k.day)),
    ),
    latestChecks: vi.fn(async () => checks),
    saveCheck: vi.fn(async () => {}),
  };
  const accounts = {
    list: vi.fn(async () => [{ id: 'bank' }, { id: 'card' }]),
    assertOwned: vi.fn(async (_t: unknown, [id]: string[]) => {
      if (id === 'foreign')
        throw new GraphQLError('x', code('ACCOUNT_NOT_FOUND'));
    }),
  };
  const service = new BalancesService(
    repo as unknown as BalancesRepository,
    accounts as unknown as AccountsService,
  );
  return { repo, service };
};

describe('BalancesService', () => {
  it('gives every account its balance, or none, and how the last check stands now', async () => {
    const { service } = setup(
      [
        { accountId: 'bank', day: '2026-05-31', balance: 900.1 },
        { accountId: 'bank', day: '2026-05-10', balance: 1000.3 },
      ],
      [
        { accountId: 'bank', date: '2026-05-10', balance: 1000 },
        { accountId: 'card', date: '2026-05-10', balance: 5 }, // no opening any more
      ],
    );
    expect(await service.list(A, '2026-05-31')).toEqual([
      {
        accountId: 'bank',
        balance: 900.1,
        lastCheck: { date: '2026-05-10', balance: 1000, difference: -0.3 },
      },
      { accountId: 'card', balance: null, lastCheck: null },
    ]);
  });

  it('records a check and answers the difference, changing nothing else', async () => {
    const { service, repo } = setup([
      { accountId: 'bank', day: '2026-05-10', balance: 1000.3 },
    ]);
    const check = { accountId: 'bank', date: '2026-05-10', balance: 1000.5 };
    expect(await service.check(A, check)).toEqual({
      date: '2026-05-10',
      balance: 1000.5,
      difference: 0.2,
    });
    expect(repo.saveCheck).toHaveBeenCalledExactlyOnceWith('hh-a', check);
    for (const [over, why] of [
      [{ accountId: 'foreign' }, 'ACCOUNT_NOT_FOUND'],
      [{ accountId: 'card' }, 'NO_OPENING_BALANCE'],
      [{ date: 'x' }, 'INVALID_BALANCE'],
      [{ balance: 1e13 }, 'INVALID_BALANCE'],
    ] as const)
      await expect(
        service.check(A, { ...check, ...over }),
      ).rejects.toMatchObject(code(why));
    expect(repo.saveCheck).toHaveBeenCalledOnce();
  });

  it('refuses days that are not days, and too many', async () => {
    const { service } = setup([]);
    await expect(service.on(A, ['x'])).rejects.toMatchObject(
      code('INVALID_FILTER'),
    );
    await expect(
      service.on(
        A,
        Array.from({ length: 401 }, () => '2026-05-10'),
      ),
    ).rejects.toMatchObject(code('INVALID_FILTER'));
  });

  it('delegates with the tenant from context', () => {
    const service = { list: vi.fn(), check: vi.fn() };
    const r = new BalancesResolver(service as unknown as BalancesService);
    r.accountBalances(A, '2026-05-31');
    r.checkBalance(A, 'bank', '2026-05-10', 5);
    expect(service.list).toHaveBeenCalledWith(A, '2026-05-31');
    expect(service.check).toHaveBeenCalledWith(A, {
      accountId: 'bank',
      date: '2026-05-10',
      balance: 5,
    });
  });
});
