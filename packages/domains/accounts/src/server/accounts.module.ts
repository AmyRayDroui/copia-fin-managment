import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { AccountsRepository } from './accounts.repository.js';
import { AccountsResolver } from './accounts.resolver.js';
import { AccountsService } from './accounts.service.js';
import { PrismaAccountsRepository } from './prisma-accounts.repository.js';

export interface AccountsOptions {
  databaseUrl: string;
}
const OPTIONS = Symbol('ACCOUNTS_OPTIONS');

@Module({})
export class AccountsModule {
  static registerAsync(opts: {
    inject?: unknown[];
    useFactory: (...args: never[]) => AccountsOptions;
  }): DynamicModule {
    return {
      module: AccountsModule,
      providers: [
        {
          provide: OPTIONS,
          inject: (opts.inject ?? []) as never[],
          useFactory: opts.useFactory,
        },
        {
          provide: AccountsRepository,
          inject: [OPTIONS],
          useFactory: (o: AccountsOptions) =>
            new PrismaAccountsRepository(createPrismaClient(o.databaseUrl)),
        },
        AccountsService,
        AccountsResolver,
      ],
      exports: [AccountsService],
    };
  }
}
