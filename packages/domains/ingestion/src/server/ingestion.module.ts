import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { FileCleanupService } from './file-cleanup.service.js';
import { ImportConsumer } from './import.consumer.js';
import { ImportJobRepository } from './import-job.repository.js';
import { ImportProcessor } from './import.processor.js';
import { ImportsController, ImportsGuard } from './imports.controller.js';
import { ImportsResolver } from './imports.resolver.js';
import { ImportsService } from './imports.service.js';
import {
  API_OPTIONS,
  WORKER_OPTIONS,
  type ApiOptions,
  type WorkerOptions,
} from './options.js';
import { ParserRegistry } from './parsers/registry.js';
import { PrismaImportJobRepository } from './prisma-import-job.repository.js';

interface Registration<O> {
  /** Must provide AccountsService, LedgerService (and CategorizationService for the worker). MessagingModule is global. */
  imports?: DynamicModule[];
  inject?: unknown[];
  useFactory: (...args: never[]) => O;
}

const shared = (token: symbol, reg: Registration<{ databaseUrl: string }>) => [
  {
    provide: token,
    inject: (reg.inject ?? []) as never[],
    useFactory: reg.useFactory,
  },
  {
    provide: ImportJobRepository,
    inject: [token],
    useFactory: (o: { databaseUrl: string }) =>
      new PrismaImportJobRepository(createPrismaClient(o.databaseUrl)),
  },
  { provide: ParserRegistry, useValue: new ParserRegistry() },
];

/** API side: `POST /imports`, `importJobs`, `importJob`, `rollbackImport`. */
@Module({})
export class IngestionApiModule {
  static registerAsync(reg: Registration<ApiOptions>): DynamicModule {
    return {
      module: IngestionApiModule,
      imports: reg.imports ?? [],
      controllers: [ImportsController],
      providers: [
        ...shared(API_OPTIONS, reg),
        ImportsService,
        ImportsGuard,
        ImportsResolver,
      ],
      exports: [ImportsService],
    };
  }
}

/** Worker side: the `imports.process` consumer and the uploaded-file cleanup timer. */
@Module({})
export class IngestionWorkerModule {
  static registerAsync(reg: Registration<WorkerOptions>): DynamicModule {
    return {
      module: IngestionWorkerModule,
      imports: reg.imports ?? [],
      providers: [
        ...shared(WORKER_OPTIONS, reg),
        ImportProcessor,
        ImportConsumer,
        FileCleanupService,
      ],
      exports: [ImportProcessor, FileCleanupService],
    };
  }
}
