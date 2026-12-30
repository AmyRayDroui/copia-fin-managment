import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { GoalsRepository } from './goals.repository.js';
import { GoalsResolver } from './goals.resolver.js';
import { GoalsService } from './goals.service.js';
import { PrismaGoalsRepository } from './prisma-goals.repository.js';

export interface GoalsOptions {
  databaseUrl: string;
}
const OPTIONS = Symbol('GOALS_OPTIONS');

/** Needs `imports` to provide NetWorthService. */
@Module({})
export class GoalsModule {
  static registerAsync(opts: {
    imports?: DynamicModule[];
    inject?: unknown[];
    useFactory: (...args: never[]) => GoalsOptions;
  }): DynamicModule {
    return {
      module: GoalsModule,
      imports: opts.imports ?? [],
      providers: [
        {
          provide: OPTIONS,
          inject: (opts.inject ?? []) as never[],
          useFactory: opts.useFactory,
        },
        {
          provide: GoalsRepository,
          inject: [OPTIONS],
          useFactory: (o: GoalsOptions) =>
            new PrismaGoalsRepository(createPrismaClient(o.databaseUrl)),
        },
        GoalsService,
        GoalsResolver,
      ],
      exports: [GoalsService],
    };
  }
}
