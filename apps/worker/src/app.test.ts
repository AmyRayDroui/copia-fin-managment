import 'reflect-metadata';
import { BillsService, BillsWorker } from '@hl/bills/server';
import { ConnectionsWorker, DeliveryService } from '@hl/connections/server';
import { ImportConsumer, ImportProcessor } from '@hl/ingestion/server';
import { Test } from '@nestjs/testing';
import { expect, it } from 'vitest';
import { AppModule } from './app.module.js';

it('composes the worker (consumers stubbed: no broker or database in unit tests)', async () => {
  const consume = { onApplicationBootstrap: () => {} };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ImportConsumer)
    .useValue(consume)
    .overrideProvider(BillsWorker)
    .useValue(consume)
    .overrideProvider(ConnectionsWorker)
    .useValue(consume)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  expect(app.get(ImportProcessor)).toBeInstanceOf(ImportProcessor);
  expect(app.get(BillsService)).toBeInstanceOf(BillsService);
  expect(app.get(DeliveryService).enabled).toBe(false); // no key
  await app.close();
});
