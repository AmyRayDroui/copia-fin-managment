import 'reflect-metadata';
import { LedgerService } from '@hl/ledger/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import {
  CategorizationRepository,
  type RuleData,
  type RuleView,
} from './categorization.repository.js';
import { CategorizationModule } from './categorization.module.js';
import { CategorizationResolver } from './categorization.resolver.js';
import { CategorizationService } from './categorization.service.js';

class MemoryRepo extends CategorizationRepository {
  rows: (RuleView & { householdId: string })[] = [];
  private n = 0;
  async list(hh: string) {
    return this.rows
      .filter((r) => r.householdId === hh)
      .sort((a, b) => a.priority - b.priority);
  }
  async find(hh: string, id: string) {
    return this.rows.find((r) => r.id === id && r.householdId === hh) ?? null;
  }
  async create(hh: string, data: RuleData) {
    const row = { id: `r${++this.n}`, householdId: hh, ...data };
    this.rows.push(row);
    return row;
  }
  async update(hh: string, id: string, patch: Partial<RuleData>) {
    const row = await this.find(hh, id);
    return row ? Object.assign(row, patch) : null;
  }
  async delete(hh: string, id: string) {
    const i = this.rows.findIndex((r) => r.id === id && r.householdId === hh);
    if (i >= 0) this.rows.splice(i, 1);
    return i >= 0;
  }
  async deleteByCategory(hh: string, categoryId: string) {
    this.rows = this.rows.filter(
      (r) => r.householdId !== hh || r.categoryId !== categoryId,
    );
  }
}

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };
const code = (c: string) => ({ extensions: { code: c } });
const valid = {
  match: 'contains',
  pattern: ' Netflix ',
  categoryId: 'cat-1',
  priority: 1,
};
type Txn = {
  id: string;
  description: string;
  categoryId: string | null;
  accountId?: string;
};
const setup = (
  known = ['cat-1'],
  txns: Txn[] = [],
  systemKeys: Record<string, string> = {},
) => {
  const repo = new MemoryRepo();
  const ledger = {
    registerCleanup: vi.fn(),
    categories: vi.fn(async () =>
      known.map((id) => ({ id, systemKey: systemKeys[id] ?? null })),
    ),
    // two pages, to exercise paging
    transactions: vi.fn(
      async (_t: unknown, _f: unknown, after: string | null) => {
        const from = after ? Number(after) : 0;
        const open = txns.filter((t) => t.categoryId === null);
        const page = open.slice(from, from + 1);
        return {
          edges: page.map((node) => ({ node })),
          pageInfo: {
            hasNextPage: from + 1 < open.length,
            endCursor: String(from + 1),
          },
        };
      },
    ),
    bulkCategorize: vi.fn(async (_t: unknown, ids: string[]) => ids.length),
    bulkMarkTransfer: vi.fn(async (_t: unknown, ids: string[]) => ids.length),
    accountIds: vi.fn(async () => ['bank', 'card']),
  };
  return {
    repo,
    ledger,
    service: new CategorizationService(
      repo,
      ledger as unknown as LedgerService,
    ),
  };
};

describe('CategorizationService', () => {
  it('creates (trimming), lists, updates and deletes', async () => {
    const { service } = setup(['cat-1', 'cat-2']);
    const r = await service.create(A, valid);
    expect(r).toMatchObject({ pattern: 'Netflix', match: 'contains' });
    expect(
      await service.update(A, r.id, { categoryId: 'cat-2', priority: 3 }),
    ).toMatchObject({ categoryId: 'cat-2', priority: 3, pattern: 'Netflix' });
    expect(await service.list(A)).toHaveLength(1);
    expect(await service.delete(A, r.id)).toBe(true);
    expect(await service.list(A)).toEqual([]);
  });

  it.each([
    [{ ...valid, match: 'glob' }],
    [{ ...valid, pattern: '  ' }],
    [{ ...valid, pattern: 'x'.repeat(201) }],
    [{ ...valid, priority: 1.5 }],
    [{ ...valid, priority: -1 }],
    [{ ...valid, match: 'regex', pattern: '(' }],
    [{ ...valid, match: 'regex', pattern: '(a+)+' }],
  ])('rejects invalid rule %j', async (input) => {
    await expect(setup().service.create(A, input)).rejects.toMatchObject(
      code('INVALID_RULE'),
    );
  });

  it('rejects an unknown category and bad updates', async () => {
    const { service } = setup();
    await expect(
      service.create(A, { ...valid, categoryId: 'nope' }),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
    const r = await service.create(A, valid);
    await expect(
      service.update(A, r.id, { match: 'regex', pattern: '(' }),
    ).rejects.toMatchObject(code('INVALID_RULE'));
    await expect(
      service.update(A, r.id, { match: 'regex' }),
    ).resolves.toMatchObject({ match: 'regex' });
    await expect(service.update(A, 'nope', {})).rejects.toMatchObject(
      code('RULE_NOT_FOUND'),
    );
    await expect(service.delete(A, 'nope')).rejects.toMatchObject(
      code('RULE_NOT_FOUND'),
    );
  });

  it('drops the rules of a deleted category, in that household only', async () => {
    const { service, repo, ledger } = setup();
    service.onModuleInit();
    for (const hh of ['hh-a', 'hh-b'])
      for (const categoryId of ['cat-1', 'cat-2'])
        await repo.create(hh, {
          ...valid,
          match: 'contains',
          transferAccountId: null,
          categoryId,
        });
    await ledger.registerCleanup.mock.calls[0]![0].categoryDeleted(A, 'cat-1');
    expect((await service.list(A)).map((r) => r.categoryId)).toEqual(['cat-2']);
    expect(await service.list(B)).toHaveLength(2);
  });

  it('activeRules drops rules whose category was deleted', async () => {
    const { service, repo } = setup(['cat-1']);
    await repo.create('hh-a', {
      ...valid,
      match: 'contains',
      transferAccountId: null,
      categoryId: 'gone',
    });
    await repo.create('hh-a', {
      ...valid,
      match: 'contains',
      transferAccountId: null,
      pattern: 'ok',
    });
    expect((await service.activeRules(A)).map((r) => r.pattern)).toEqual([
      'ok',
    ]);
  });

  it('adds built-in keyword rules for system categories, after user rules', async () => {
    const { service, repo } = setup(['cat-1', 'groc'], [], {
      groc: 'groceries',
    });
    await repo.create('hh-a', {
      ...valid,
      match: 'contains',
      transferAccountId: null,
      pattern: 'שופרסל',
    });
    const rules = await service.activeRules(A);
    expect(rules[0]).toMatchObject({ pattern: 'שופרסל', categoryId: 'cat-1' });
    expect(rules.some((r) => r.categoryId === 'groc')).toBe(true);
    // a default whose system category is missing is skipped
    expect(rules.every((r) => ['cat-1', 'groc'].includes(r.categoryId!))).toBe(
      true,
    );
  });

  it('creating a rule categorizes existing uncategorized rows only', async () => {
    const { service, ledger } = setup(
      ['cat-1'],
      [
        { id: 't1', description: 'NETFLIX.COM', categoryId: null },
        { id: 't2', description: 'NETFLIX.COM', categoryId: 'cat-9' },
        { id: 't3', description: 'other', categoryId: null },
        { id: 't4', description: 'netflix', categoryId: null },
      ],
    );
    await service.create(A, valid);
    expect(ledger.bulkCategorize).toHaveBeenCalledOnce();
    expect(ledger.bulkCategorize).toHaveBeenCalledWith(
      A,
      ['t1', 't4'],
      'cat-1',
      { onlyUncategorized: true }, // someone may set a category while the rules run
    );
    expect(await service.applyRules(A)).toBe(2);
  });

  it('a rule can mark transfers instead, and never both', async () => {
    const { service, ledger, repo } = setup(
      ['cat-1'],
      [
        {
          id: 't1',
          description: 'CARD PAY',
          categoryId: null,
          accountId: 'bank',
        },
        {
          id: 't2',
          description: 'card pay',
          categoryId: null,
          accountId: 'card',
        },
      ],
    );
    const input = { match: 'contains', pattern: 'card pay', priority: 1 };
    const rule = await service.create(A, {
      ...input,
      transferAccountId: 'card',
    });
    expect(rule).toMatchObject({ categoryId: null, transferAccountId: 'card' });
    // Not the card's own row: that would be a transfer to itself.
    expect(ledger.bulkMarkTransfer).toHaveBeenCalledExactlyOnceWith(
      A,
      ['t1'],
      'card',
    );
    expect(ledger.bulkCategorize).not.toHaveBeenCalled();
    expect(
      await service.update(A, rule.id, { categoryId: 'cat-1' }),
    ).toMatchObject({ categoryId: 'cat-1', transferAccountId: null });
    expect(
      await service.update(A, rule.id, { transferAccountId: 'card' }),
    ).toMatchObject({ categoryId: null, transferAccountId: 'card' });

    for (const [bad, why] of [
      [input, 'INVALID_RULE'],
      [
        { ...input, categoryId: 'cat-1', transferAccountId: 'card' },
        'INVALID_RULE',
      ],
      [{ ...input, transferAccountId: 'foreign' }, 'ACCOUNT_NOT_FOUND'],
    ] as const)
      await expect(service.create(A, bad)).rejects.toMatchObject(code(why));

    // A deleted account's rule is skipped, not fatal.
    await repo.create('hh-a', {
      ...input,
      match: 'contains',
      categoryId: null,
      transferAccountId: 'gone',
    });
    expect(
      (await service.activeRules(A)).map((r) => r.transferAccountId),
    ).toEqual(['card']);
  });

  it('isolates households (kernel harness) and blocks cross-household writes', async () => {
    const { service } = setup();
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) => void (await service.create(t, valid)),
      list: async (t) =>
        (await service.list(t)).map(() => ({ householdId: t.householdId })),
    });
    const [b] = await service.list(B);
    await expect(
      service.update(A, b!.id, { priority: 9 }),
    ).rejects.toMatchObject(code('RULE_NOT_FOUND'));
    await expect(service.delete(A, b!.id)).rejects.toMatchObject(
      code('RULE_NOT_FOUND'),
    );
    expect((await service.list(B))[0]!.priority).toBe(1);
  });
});

describe('CategorizationResolver', () => {
  it('exposes rules + CRUD with no householdId argument', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([CategorizationResolver]),
    );
    await app.close();
    for (const op of [
      'rules: [Rule!]!',
      'createRule(input: CreateRuleInput!): Rule!',
      'updateRule(id: ID!, input: UpdateRuleInput!): Rule!',
      'deleteRule(id: ID!): Boolean!',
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
    const r = new CategorizationResolver(
      service as unknown as CategorizationService,
    );
    r.listRules(A);
    r.createRule(A, valid);
    r.updateRule(A, 'i', { priority: 2 });
    r.deleteRule(A, 'i');
    expect(service.list).toHaveBeenCalledWith(A);
    expect(service.create).toHaveBeenCalledWith(A, valid);
    expect(service.update).toHaveBeenCalledWith(A, 'i', { priority: 2 });
    expect(service.delete).toHaveBeenCalledWith(A, 'i');
  });
});

describe('CategorizationModule', () => {
  it('registers with the service exported', () => {
    const m = CategorizationModule.registerAsync({
      useFactory: () => ({ databaseUrl: 'postgresql://x' }),
    });
    expect(m.exports).toContain(CategorizationService);
  });
});
