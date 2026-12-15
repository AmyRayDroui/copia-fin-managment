import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { BudgetingRepository } from './budgeting.repository.js';
import { BudgetingResolver } from './budgeting.resolver.js';
import { BudgetingService } from './budgeting.service.js';
import { PrismaBudgetingRepository } from './prisma-budgeting.repository.js';

export interface BudgetingOptions {
  databaseUrl: string;
}
const OPTIONS = Symbol('BUDGETING_OPTIONS');

/** Needs `imports` to provide LedgerService (category checks and actuals). */
@Module({})
export class BudgetingModule {
  static registerAsync(opts: {
    imports?: DynamicModule[];
    inject?: unknown[];
    useFactory: (...args: never[]) => BudgetingOptions;
  }): DynamicModule {
    return {
      module: BudgetingModule,
      imports: opts.imports ?? [],
      providers: [
        {
          provide: OPTIONS,
          inject: (opts.inject ?? []) as never[],
          useFactory: opts.useFactory,
        },
        {
          provide: BudgetingRepository,
          inject: [OPTIONS],
          useFactory: (o: BudgetingOptions) =>
            new PrismaBudgetingRepository(createPrismaClient(o.databaseUrl)),
        },
        BudgetingService,
        BudgetingResolver,
      ],
      exports: [BudgetingService],
    };
  }
}
