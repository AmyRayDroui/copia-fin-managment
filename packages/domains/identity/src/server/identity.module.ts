import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthProvider } from './auth.js';
import { AuthGuard } from './auth.guard.js';
import { createAuthProvider, type AuthConfig } from './create-auth-provider.js';
import { IdentityRepository } from './identity.repository.js';
import { IdentityResolver } from './identity.resolver.js';
import { IdentityService } from './identity.service.js';
import { PrismaIdentityRepository } from './prisma-identity.repository.js';

export interface IdentityOptions {
  databaseUrl: string;
  auth: AuthConfig;
}
const OPTIONS = Symbol('IDENTITY_OPTIONS');

@Module({})
export class IdentityModule {
  static registerAsync(opts: {
    inject?: unknown[];
    useFactory: (...args: never[]) => IdentityOptions;
  }): DynamicModule {
    return {
      module: IdentityModule,
      providers: [
        {
          provide: OPTIONS,
          inject: (opts.inject ?? []) as never[],
          useFactory: opts.useFactory,
        },
        {
          provide: AuthProvider,
          inject: [OPTIONS],
          useFactory: (o: IdentityOptions) => createAuthProvider(o.auth),
        },
        {
          provide: IdentityRepository,
          inject: [OPTIONS],
          useFactory: (o: IdentityOptions) =>
            new PrismaIdentityRepository(createPrismaClient(o.databaseUrl)),
        },
        IdentityService,
        IdentityResolver,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [IdentityService],
    };
  }
}
