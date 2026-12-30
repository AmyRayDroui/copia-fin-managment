import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { LedgerRepository } from './ledger.repository.js';
import { LedgerResolver } from './ledger.resolver.js';
import { LedgerService } from './ledger.service.js';
import { BalancesRepository } from './balances.repository.js';
import { BalancesResolver } from './balances.resolver.js';
import { BalancesService } from './balances.service.js';
import { PrismaBalancesRepository } from './prisma-balances.repository.js';
import { PrismaLedgerRepository } from './prisma-ledger.repository.js';
import { PrismaSuggestionsRepository } from './prisma-suggestions.repository.js';
import { SuggestionsRepository } from './suggestions.repository.js';
import { SuggestionsResolver } from './suggestions.resolver.js';
import { SuggestionsService } from './suggestions.service.js';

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
        {
          provide: SuggestionsRepository,
          inject: [OPTIONS],
          useFactory: (o: LedgerOptions) =>
            new PrismaSuggestionsRepository(createPrismaClient(o.databaseUrl)),
        },
        {
          provide: BalancesRepository,
          inject: [OPTIONS],
          useFactory: (o: LedgerOptions) =>
            new PrismaBalancesRepository(createPrismaClient(o.databaseUrl)),
        },
        LedgerService,
        LedgerResolver,
        BalancesService,
        BalancesResolver,
        SuggestionsService,
        SuggestionsResolver,
      ],
      exports: [LedgerService, SuggestionsService, BalancesService],
    };
  }
}
