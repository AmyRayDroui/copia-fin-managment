import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { BillsRepository } from './bills.repository.js';
import { BillsResolver } from './bills.resolver.js';
import { BillsService } from './bills.service.js';
import {
  BILLS_WORKER_OPTIONS,
  BillsWorker,
  type BillsWorkerOptions,
} from './bills.worker.js';
import { PrismaBillsRepository } from './prisma-bills.repository.js';

export interface BillsOptions {
  databaseUrl: string;
}
const OPTIONS = Symbol('BILLS_OPTIONS');

interface Registration<T> {
  imports?: DynamicModule[];
  inject?: unknown[];
  useFactory: (...args: never[]) => T;
}
const shared = <T extends BillsOptions>(
  token: symbol,
  reg: Registration<T>,
) => [
  {
    provide: token,
    inject: (reg.inject ?? []) as never[],
    useFactory: reg.useFactory,
  },
  {
    provide: BillsRepository,
    inject: [token],
    useFactory: (o: BillsOptions) =>
      new PrismaBillsRepository(createPrismaClient(o.databaseUrl)),
  },
  BillsService,
];

/** For the API. Needs `imports` to provide LedgerService. */
@Module({})
export class BillsModule {
  static registerAsync(reg: Registration<BillsOptions>): DynamicModule {
    return {
      module: BillsModule,
      imports: reg.imports ?? [],
      providers: [...shared(OPTIONS, reg), BillsResolver],
      exports: [BillsService],
    };
  }
}

/** For the worker: no GraphQL, but the queue and the timer. */
@Module({})
export class BillsWorkerModule {
  static registerAsync(reg: Registration<BillsWorkerOptions>): DynamicModule {
    return {
      module: BillsWorkerModule,
      imports: reg.imports ?? [],
      providers: [...shared(BILLS_WORKER_OPTIONS, reg), BillsWorker],
      exports: [BillsService],
    };
  }
}
