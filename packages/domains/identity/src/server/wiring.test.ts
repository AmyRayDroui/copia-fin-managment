import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { IdentityModule } from './identity.module.js';
import { IdentityResolver } from './identity.resolver.js';
import { IdentityService } from './identity.service.js';

describe('IdentityResolver', () => {
  it('exposes the SPEC §7 operations', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([IdentityResolver]),
    );
    await app.close();
    for (const op of [
      'me: User!',
      'household: Household!',
      'inviteMember: Invite!',
      'acceptInvite(token: String!): Household!',
      'updateLocale(locale: String!): User!',
    ])
      expect(sdl).toContain(op);
  });

  it('delegates every operation to the service with the tenant from context', () => {
    const service = {
      me: vi.fn(),
      household: vi.fn(),
      inviteMember: vi.fn(),
      acceptInvite: vi.fn(),
      updateLocale: vi.fn(),
    };
    const r = new IdentityResolver(service as unknown as IdentityService);
    const t = { userId: 'u', householdId: 'h' };
    r.me(t);
    r.household(t);
    r.inviteMember(t);
    r.acceptInvite(t, 'tok');
    r.updateLocale(t, 'he');
    expect(service.me).toHaveBeenCalledWith(t);
    expect(service.household).toHaveBeenCalledWith(t);
    expect(service.inviteMember).toHaveBeenCalledWith(t);
    expect(service.acceptInvite).toHaveBeenCalledWith(t, 'tok');
    expect(service.updateLocale).toHaveBeenCalledWith(t, 'he');
  });
});

describe('IdentityModule', () => {
  it('wires the service from options (no DB is touched for a bad token)', async () => {
    const app = await NestFactory.createApplicationContext(
      IdentityModule.registerAsync({
        useFactory: () => ({
          databaseUrl: 'postgresql://unused:unused@127.0.0.1:1/unused',
          auth: { nodeEnv: 'test', provider: 'fake', fakeSecret: 's' },
        }),
      }),
      { logger: false },
    );
    await expect(
      app.get(IdentityService).authenticate('bad'),
    ).rejects.toMatchObject({ extensions: { code: 'UNAUTHENTICATED' } });
    await app.close();
  });
});
