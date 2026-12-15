import { Module, type DynamicModule } from '@nestjs/common';
import { InsightsResolver } from './insights.resolver.js';
import { InsightsService } from './insights.service.js';

/** Read-only; needs `imports` to provide LedgerService. */
@Module({})
export class InsightsModule {
  static register(opts: { imports: DynamicModule[] }): DynamicModule {
    return {
      module: InsightsModule,
      imports: opts.imports,
      providers: [InsightsService, InsightsResolver],
      exports: [InsightsService],
    };
  }
}
