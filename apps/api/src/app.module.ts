import { createPrismaClient } from '@hl/db';
import { RealtimeModule } from '@hl/realtime/server';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import {
  accountsModule,
  billsModule,
  budgetingModule,
  categorizationModule,
  goalsModule,
  insightsModule,
  ledgerModule,
  netWorthModule,
} from './accounts-ledger.module.js';
import { validateEnv, type Env } from './env.js';
import { connectionsModule } from './connections.module.js';
import { exportsModule } from './exports.module.js';
import { AppGraphQLModule } from './graphql/graphql.module.js';
import { identityModule } from './identity.module.js';
import { ingestionModule } from './ingestion.module.js';
import { HealthController } from './health.controller.js';
import { messagingModule } from './messaging.module.js';
import { READY_DB, ReadyController } from './ready.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      envFilePath: ['.env', '../../.env'],
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL', { infer: true }),
          // Never log credentials: session tokens ride in the Authorization and Cookie headers.
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers["x-hh-signature"]',
              'res.headers["set-cookie"]',
            ],
            censor: '[redacted]',
          },
        },
      }),
    }),
    messagingModule,
    RealtimeModule,
    identityModule,
    accountsModule,
    ledgerModule,
    categorizationModule,
    budgetingModule,
    billsModule,
    netWorthModule,
    goalsModule,
    insightsModule,
    ingestionModule,
    exportsModule,
    connectionsModule,
    AppGraphQLModule,
  ],
  controllers: [HealthController, ReadyController],
  providers: [
    {
      provide: READY_DB,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        createPrismaClient(config.get('DATABASE_URL', { infer: true })),
    },
  ],
})
export class AppModule {}
