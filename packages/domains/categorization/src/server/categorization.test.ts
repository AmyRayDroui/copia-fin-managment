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
const setup = (known = ['cat-1']) => {
  const repo = new MemoryRepo();
  const ledger = {
    categories: vi.fn(async () => known.map((id) => ({ id }))),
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

  it('activeRules drops rules whose category was deleted', async () => {
    const { service, repo } = setup(['cat-1']);
    await repo.create('hh-a', {
      ...valid,
      match: 'contains',
      categoryId: 'gone',
    });
    await repo.create('hh-a', { ...valid, match: 'contains', pattern: 'ok' });
    expect((await service.activeRules(A)).map((r) => r.pattern)).toEqual([
      'ok',
    ]);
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
