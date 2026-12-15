import { Module, type DynamicModule } from '@nestjs/common';
import { InsightsConsumer } from './insights.consumer.js';
import { InsightsResolver } from './insights.resolver.js';
import { InsightsService } from './insights.service.js';

/** Read-only (plus the summary-changed relay); needs `imports` to provide LedgerService. MessagingModule/RealtimeModule are global. */
@Module({})
export class InsightsModule {
  static register(opts: { imports: DynamicModule[] }): DynamicModule {
    return {
      module: InsightsModule,
      imports: opts.imports,
      providers: [InsightsService, InsightsResolver, InsightsConsumer],
      exports: [InsightsService],
    };
  }
}
