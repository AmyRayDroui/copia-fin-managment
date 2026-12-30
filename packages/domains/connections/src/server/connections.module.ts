import { createPrismaClient } from '@hl/db';
import { Module, type DynamicModule } from '@nestjs/common';
import { ConnectionsRepository } from './connections.repository.js';
import { ConnectionsResolver } from './connections.resolver.js';
import {
  CONNECTIONS_OPTIONS,
  ConnectionsService,
  type ConnectionsOptions,
} from './connections.service.js';
import {
  CONNECTIONS_WORKER_OPTIONS,
  ConnectionsWorker,
  type ConnectionsWorkerOptions,
} from './connections.worker.js';
import { DELIVERY_OPTIONS, DeliveryService } from './delivery.service.js';
import { IntegrationsController } from './integrations.controller.js';
import { HttpsPeerClient, PeerClient } from './peer-client.js';
import { PrismaConnectionsRepository } from './prisma-connections.repository.js';

interface Registration<T> {
  imports?: DynamicModule[];
  inject?: unknown[];
  useFactory: (...args: never[]) => T;
}
const shared = <T extends { databaseUrl: string }>(
  token: symbol,
  reg: Registration<T>,
) => [
  {
    provide: token,
    inject: (reg.inject ?? []) as never[],
    useFactory: reg.useFactory,
  },
  {
    provide: ConnectionsRepository,
    inject: [token],
    useFactory: (o: T) =>
      new PrismaConnectionsRepository(createPrismaClient(o.databaseUrl)),
  },
  { provide: PeerClient, useFactory: () => new HttpsPeerClient() },
];

/** For the API: pairing and incoming events. Needs identity, accounts and ledger. */
@Module({})
export class ConnectionsModule {
  static registerAsync(reg: Registration<ConnectionsOptions>): DynamicModule {
    return {
      module: ConnectionsModule,
      imports: reg.imports ?? [],
      controllers: [IntegrationsController],
      providers: [
        ...shared(CONNECTIONS_OPTIONS, reg),
        ConnectionsService,
        ConnectionsResolver,
      ],
      exports: [ConnectionsService],
    };
  }
}

/** For the worker: outgoing events. Needs accounts and bills. */
@Module({})
export class ConnectionsWorkerModule {
  static registerAsync(
    reg: Registration<ConnectionsWorkerOptions>,
  ): DynamicModule {
    return {
      module: ConnectionsWorkerModule,
      imports: reg.imports ?? [],
      providers: [
        ...shared(CONNECTIONS_WORKER_OPTIONS, reg),
        { provide: DELIVERY_OPTIONS, useExisting: CONNECTIONS_WORKER_OPTIONS },
        DeliveryService,
        ConnectionsWorker,
      ],
      exports: [DeliveryService],
    };
  }
}
