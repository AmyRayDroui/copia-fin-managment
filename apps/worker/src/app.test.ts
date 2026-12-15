import 'reflect-metadata';
import { ImportConsumer, ImportProcessor } from '@hl/ingestion/server';
import { Test } from '@nestjs/testing';
import { expect, it } from 'vitest';
import { AppModule } from './app.module.js';

it('composes the ingestion worker (consumer stubbed: no broker in unit tests)', async () => {
  const consume = { onApplicationBootstrap: () => {} };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ImportConsumer)
    .useValue(consume)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  expect(app.get(ImportProcessor)).toBeInstanceOf(ImportProcessor);
  await app.close();
});
