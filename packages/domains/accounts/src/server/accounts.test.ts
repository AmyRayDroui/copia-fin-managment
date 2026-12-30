import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { AccountsModule } from './accounts.module.js';
import {
  AccountsRepository,
  type AccountData,
  type AccountView,
  type OpeningBalance,
} from './accounts.repository.js';
import { AccountsResolver } from './accounts.resolver.js';
import { AccountsService } from './accounts.service.js';

/** In-memory stand-in for the Prisma repository; scopes by householdId like the real one. */
class MemoryRepo extends AccountsRepository {
  rows: (AccountView & { householdId: string })[] = [];
  inUse = new Set<string>();
  private n = 0;
  async list(householdId: string) {
    return this.rows.filter((r) => r.householdId === householdId);
  }
  async create(householdId: string, data: AccountData) {
    const row = {
      id: `a${++this.n}`,
      householdId,
      importSource: null,
      openingBalance: null,
      openingDate: null,
      ...data,
    };
    this.rows.push(row);
    return row;
  }
  async update(householdId: string, id: string, data: Partial<AccountData>) {
    const row = this.rows.find(
      (r) => r.id === id && r.householdId === householdId,
    );
    return row ? Object.assign(row, data) : null;
  }
  async setOpening(hh: string, id: string, o: OpeningBalance | null) {
    const row = this.rows.find((r) => r.id === id && r.householdId === hh);
    return row
      ? Object.assign(row, {
          openingBalance: o && o.balance,
          openingDate: o && o.date,
        })
      : null;
  }
  async delete(householdId: string, id: string) {
    const i = this.rows.findIndex(
      (r) => r.id === id && r.householdId === householdId,
    );
    if (i < 0) return false;
    this.rows.splice(i, 1);
    return true;
  }
  async ownedIds(householdId: string, ids: string[]) {
    return this.rows
      .filter((r) => r.householdId === householdId && ids.includes(r.id))
      .map((r) => r.id);
  }
}

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };
const valid = { name: ' Checking ', type: 'bank', currency: 'ILS' };
const setup = () => {
  const repo = new MemoryRepo();
  return { repo, service: new AccountsService(repo) };
};
const code = (c: string) => ({ extensions: { code: c } });

describe('opening balance', () => {
  it('is set, checked, and forgotten', async () => {
    const { service } = setup();
    const { id } = await service.create(A, valid);
    const opening = { balance: -120.5, date: '2026-01-31' };
    expect(await service.setOpening(A, id, opening)).toMatchObject({
      openingBalance: -120.5,
      openingDate: '2026-01-31',
    });
    for (const bad of [
      { ...opening, date: '2026-02-30' },
      { ...opening, date: 'soon' },
      { ...opening, date: '' },
      { ...opening, balance: Number.NaN },
      { ...opening, balance: 1e13 },
    ])
      await expect(service.setOpening(A, id, bad)).rejects.toMatchObject(
        code('INVALID_ACCOUNT'),
      );
    await expect(service.setOpening(B, id, opening)).rejects.toMatchObject(
      code('ACCOUNT_NOT_FOUND'),
    );
    expect(await service.setOpening(A, id, null)).toMatchObject({
      openingBalance: null,
      openingDate: null,
    });
  });

  it('half an opening balance is refused, none forgets it', () => {
    const service = { setOpening: vi.fn() };
    const r = new AccountsResolver(service as unknown as AccountsService);
    r.setOpeningBalance(A, 'a', 5, '2026-01-31');
    r.setOpeningBalance(A, 'a', 5);
    r.setOpeningBalance(A, 'a', null, '2026-01-31');
    r.setOpeningBalance(A, 'a');
    expect(service.setOpening.mock.calls.map((c) => c[2])).toEqual([
      { balance: 5, date: '2026-01-31' },
      { balance: 5, date: '' },
      { balance: Number.NaN, date: '2026-01-31' },
      null,
    ]);
  });
});

describe('AccountsService CRUD', () => {
  it('creates (trimming the name), lists, updates and deletes', async () => {
    const { service } = setup();
    const a = await service.create(A, valid);
    expect(a).toMatchObject({
      name: 'Checking',
      type: 'bank',
      currency: 'ILS',
    });
    expect(await service.list(A)).toHaveLength(1);
    expect(
      await service.update(A, a.id, { name: 'Main', importSource: 'x' }),
    ).toMatchObject({ name: 'Main', importSource: 'x', currency: 'ILS' });
    expect(await service.delete(A, a.id)).toBe(true);
    expect(await service.list(A)).toEqual([]);
  });

  it('treats null in an update as "unchanged" for non-clearable fields', async () => {
    const { service } = setup();
    const a = await service.create(A, valid);
    const u = await service.update(A, a.id, {
      name: null as unknown as string,
      type: null as unknown as string,
      currency: null as unknown as string,
      importSource: null,
    });
    expect(u).toMatchObject({
      name: 'Checking',
      type: 'bank',
      currency: 'ILS',
    });
  });

  it.each([
    [{ ...valid, name: '   ' }],
    [{ ...valid, name: 'x'.repeat(101) }],
    [{ ...valid, type: 'crypto' }],
    [{ ...valid, currency: 'ils' }],
    [{ ...valid, importSource: 'x'.repeat(51) }],
  ])('rejects invalid input %j', async (input) => {
    await expect(setup().service.create(A, input)).rejects.toMatchObject(
      code('INVALID_ACCOUNT'),
    );
  });

  it('keeps a household in one currency: that of its oldest account', async () => {
    const { service, repo } = setup();
    const a = await service.create(A, valid);
    const usd = { ...valid, currency: 'USD' };
    await expect(service.create(A, usd)).rejects.toMatchObject(
      code('CURRENCY_MISMATCH'),
    );
    await expect(
      service.update(A, a.id, { currency: 'USD' }),
    ).rejects.toMatchObject(code('CURRENCY_MISMATCH'));
    await service.create(B, usd); // another household chooses for itself
    // A second currency from before this rule: renaming works, and so does moving to the shared one.
    const old = await repo.create('hh-a', { ...usd, type: 'bank' });
    await service.update(A, old.id, { name: 'Old', currency: 'USD' });
    await expect(
      service.update(A, old.id, { currency: 'EUR' }),
    ).rejects.toMatchObject(code('CURRENCY_MISMATCH'));
    expect(await service.update(A, old.id, { currency: 'ILS' })).toMatchObject({
      name: 'Old',
      currency: 'ILS',
    });
  });

  it('fails with ACCOUNT_NOT_FOUND for unknown ids', async () => {
    const { service } = setup();
    for (const patch of [{}, { currency: 'ILS' }])
      await expect(service.update(A, 'nope', patch)).rejects.toMatchObject(
        code('ACCOUNT_NOT_FOUND'),
      );
    await expect(service.delete(A, 'nope')).rejects.toMatchObject(
      code('ACCOUNT_NOT_FOUND'),
    );
  });

  it('assertOwned accepts own ids (deduplicated) and rejects foreign ones', async () => {
    const { service } = setup();
    const a = await service.create(A, valid);
    const b = await service.create(B, valid);
    await expect(service.assertOwned(A, [a.id, a.id])).resolves.toBeUndefined();
    await expect(service.assertOwned(A, [a.id, b.id])).rejects.toMatchObject(
      code('ACCOUNT_NOT_FOUND'),
    );
  });
});

describe('tenant isolation (kernel harness + explicit cross-household writes)', () => {
  it('household A never reads household B rows', async () => {
    const { service } = setup();
    await assertTenantIsolation({
      seed: async (t) => void (await service.create(t, valid)),
      list: async (t) =>
        (await service.list(t)).map(() => ({ householdId: t.householdId })),
    });
  });

  it('household A can never update or delete household B rows', async () => {
    const { service } = setup();
    const b = await service.create(B, valid);
    await expect(
      service.update(A, b.id, { name: 'hacked' }),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
    await expect(service.delete(A, b.id)).rejects.toMatchObject(
      code('ACCOUNT_NOT_FOUND'),
    );
    expect((await service.list(B))[0]!.name).toBe('Checking');
  });
});

describe('AccountsResolver', () => {
  it('exposes the SPEC §7 operations, with no householdId argument anywhere', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([AccountsResolver]),
    );
    await app.close();
    for (const op of [
      'accounts: [Account!]!',
      'createAccount(input: CreateAccountInput!): Account!',
      'updateAccount(id: ID!, input: UpdateAccountInput!): Account!',
      'deleteAccount(id: ID!): Boolean!',
    ])
      expect(sdl).toContain(op);
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('delegates with the tenant from context', () => {
    const service = {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    const r = new AccountsResolver(service as unknown as AccountsService);
    r.accounts(A);
    r.createAccount(A, valid);
    r.updateAccount(A, 'i', { name: 'n' });
    r.deleteAccount(A, 'i');
    expect(service.list).toHaveBeenCalledWith(A);
    expect(service.create).toHaveBeenCalledWith(A, valid);
    expect(service.update).toHaveBeenCalledWith(A, 'i', { name: 'n' });
    expect(service.delete).toHaveBeenCalledWith(A, 'i');
  });
});

describe('AccountsModule', () => {
  it('wires the service from options (the DB is only contacted lazily)', async () => {
    const app = await NestFactory.createApplicationContext(
      AccountsModule.registerAsync({
        useFactory: () => ({
          databaseUrl: 'postgresql://unused:unused@127.0.0.1:1/unused',
        }),
      }),
      { logger: false },
    );
    expect(app.get(AccountsService)).toBeInstanceOf(AccountsService);
    await app.close();
  });
});
