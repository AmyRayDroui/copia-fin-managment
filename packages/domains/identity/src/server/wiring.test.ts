import 'reflect-metadata';
import { RealtimeService } from '@hl/realtime/server';
import { Global, Module } from '@nestjs/common';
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
      'myHouseholds: [Household!]!',
      'switchHousehold(id: ID!): Household!',
      'makeOwner(memberId: ID!): Household!',
      'removeMember(memberId: ID!): Household!',
      'leaveHousehold: Boolean!',
      'updateDisplayName(displayName: String!): User!',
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
      myHouseholds: vi.fn(),
      switchHousehold: vi.fn(),
      makeOwner: vi.fn(),
      removeMember: vi.fn(),
      leaveHousehold: vi.fn(),
      updateDisplayName: vi.fn(),
    };
    const r = new IdentityResolver(service as unknown as IdentityService);
    const t = { userId: 'u', householdId: 'h' };
    r.me(t);
    r.household(t);
    r.inviteMember(t);
    r.acceptInvite(t, 'tok');
    r.updateLocale(t, 'he');
    r.myHouseholds(t);
    r.switchHousehold(t, 'h2');
    r.makeOwner(t, 'm');
    r.removeMember(t, 'm');
    r.leaveHousehold(t);
    r.updateDisplayName(t, 'Noa');
    expect(service.me).toHaveBeenCalledWith(t);
    expect(service.household).toHaveBeenCalledWith(t);
    expect(service.inviteMember).toHaveBeenCalledWith(t);
    expect(service.acceptInvite).toHaveBeenCalledWith(t, 'tok');
    expect(service.updateLocale).toHaveBeenCalledWith(t, 'he');
    expect(service.myHouseholds).toHaveBeenCalledWith(t);
    expect(service.switchHousehold).toHaveBeenCalledWith(t, 'h2');
    expect(service.makeOwner).toHaveBeenCalledWith(t, 'm');
    expect(service.removeMember).toHaveBeenCalledWith(t, 'm');
    expect(service.leaveHousehold).toHaveBeenCalledWith(t);
    expect(service.updateDisplayName).toHaveBeenCalledWith(t, 'Noa');
  });
});

describe('IdentityModule', () => {
  it('wires the service from options (no DB is touched for a bad token)', async () => {
    @Global()
    @Module({
      providers: [{ provide: RealtimeService, useValue: {} }],
      exports: [RealtimeService],
    })
    class StubRealtime {}
    const app = await NestFactory.createApplicationContext(
      {
        module: class TestRoot {},
        imports: [
          StubRealtime,
          IdentityModule.registerAsync({
            useFactory: () => ({
              databaseUrl: 'postgresql://unused:unused@127.0.0.1:1/unused',
              auth: { nodeEnv: 'test', provider: 'fake', fakeSecret: 's' },
            }),
          }),
        ],
      },
      { logger: false },
    );
    await expect(
      app.get(IdentityService).authenticate('bad'),
    ).rejects.toMatchObject({ extensions: { code: 'UNAUTHENTICATED' } });
    await app.close();
  });
});
