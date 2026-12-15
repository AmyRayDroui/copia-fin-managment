import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { LedgerRepository } from './ledger.repository.js';
import { LedgerResolver } from './ledger.resolver.js';
import { LedgerService } from './ledger.service.js';
import { PrismaLedgerRepository } from './prisma-ledger.repository.js';

export interface LedgerOptions {
  databaseUrl: string;
}
const OPTIONS = Symbol('LEDGER_OPTIONS');

/** Needs `imports` to provide AccountsService; MessagingModule is global (registered by the app). */
@Module({})
export class LedgerModule {
  static registerAsync(opts: {
    imports?: DynamicModule[];
    inject?: unknown[];
    useFactory: (...args: never[]) => LedgerOptions;
  }): DynamicModule {
    return {
      module: LedgerModule,
      imports: opts.imports ?? [],
      providers: [
        {
          provide: OPTIONS,
          inject: (opts.inject ?? []) as never[],
          useFactory: opts.useFactory,
        },
        {
          provide: LedgerRepository,
          inject: [OPTIONS],
          useFactory: (o: LedgerOptions) =>
            new PrismaLedgerRepository(createPrismaClient(o.databaseUrl)),
        },
        LedgerService,
        LedgerResolver,
      ],
      exports: [LedgerService],
    };
  }
}
