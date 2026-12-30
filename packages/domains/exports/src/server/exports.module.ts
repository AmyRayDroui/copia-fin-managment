import { Module, type DynamicModule } from '@nestjs/common';
import {
  ExportsController,
  ExportsGuard,
  OPTIONS,
  type ExportsOptions,
} from './exports.controller.js';
import { ExportsService } from './exports.service.js';

/** Reads through the other domains' services, so `imports` must provide them; it has no tables. */
@Module({})
export class ExportsModule {
  static registerAsync(opts: {
    imports?: DynamicModule[];
    inject?: unknown[];
    useFactory: (...args: never[]) => ExportsOptions;
  }): DynamicModule {
    return {
      module: ExportsModule,
      imports: opts.imports ?? [],
      controllers: [ExportsController],
      providers: [
        {
          provide: OPTIONS,
          inject: (opts.inject ?? []) as never[],
          useFactory: opts.useFactory,
        },
        ExportsGuard,
        ExportsService,
      ],
      exports: [ExportsService],
    };
  }
}
