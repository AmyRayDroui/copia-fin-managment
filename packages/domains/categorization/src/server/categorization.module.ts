import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { CategorizationRepository } from './categorization.repository.js';
import { CategorizationResolver } from './categorization.resolver.js';
import { CategorizationService } from './categorization.service.js';
import { PrismaCategorizationRepository } from './prisma-categorization.repository.js';

export interface CategorizationOptions {
  databaseUrl: string;
}
const OPTIONS = Symbol('CATEGORIZATION_OPTIONS');

/** Needs `imports` to provide LedgerService (category checks). */
@Module({})
export class CategorizationModule {
  static registerAsync(opts: {
    imports?: DynamicModule[];
    inject?: unknown[];
    useFactory: (...args: never[]) => CategorizationOptions;
  }): DynamicModule {
    return {
      module: CategorizationModule,
      imports: opts.imports ?? [],
      providers: [
        {
          provide: OPTIONS,
          inject: (opts.inject ?? []) as never[],
          useFactory: opts.useFactory,
        },
        {
          provide: CategorizationRepository,
          inject: [OPTIONS],
          useFactory: (o: CategorizationOptions) =>
            new PrismaCategorizationRepository(
              createPrismaClient(o.databaseUrl),
            ),
        },
        CategorizationService,
        CategorizationResolver,
      ],
      exports: [CategorizationService],
    };
  }
}
