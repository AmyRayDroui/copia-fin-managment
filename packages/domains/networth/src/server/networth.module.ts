import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { NetWorthRepository } from './networth.repository.js';
import { NetWorthResolver } from './networth.resolver.js';
import { NetWorthService } from './networth.service.js';
import { PrismaNetWorthRepository } from './prisma-networth.repository.js';

export interface NetWorthOptions {
  databaseUrl: string;
}
const OPTIONS = Symbol('NETWORTH_OPTIONS');

/** Needs `imports` to provide BalancesService (ledger). */
@Module({})
export class NetWorthModule {
  static registerAsync(opts: {
    imports?: DynamicModule[];
    inject?: unknown[];
    useFactory: (...args: never[]) => NetWorthOptions;
  }): DynamicModule {
    return {
      module: NetWorthModule,
      imports: opts.imports ?? [],
      providers: [
        {
          provide: OPTIONS,
          inject: (opts.inject ?? []) as never[],
          useFactory: opts.useFactory,
        },
        {
          provide: NetWorthRepository,
          inject: [OPTIONS],
          useFactory: (o: NetWorthOptions) =>
            new PrismaNetWorthRepository(createPrismaClient(o.databaseUrl)),
        },
        NetWorthService,
        NetWorthResolver,
      ],
      exports: [NetWorthService],
    };
  }
}
