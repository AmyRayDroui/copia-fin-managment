import { RealtimeModule } from '@hl/realtime/server';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import {
  accountsModule,
  budgetingModule,
  categorizationModule,
  insightsModule,
  ledgerModule,
} from './accounts-ledger.module.js';
import { validateEnv, type Env } from './env.js';
import { AppGraphQLModule } from './graphql/graphql.module.js';
import { identityModule } from './identity.module.js';
import { ingestionModule } from './ingestion.module.js';
import { HealthController } from './health.controller.js';
import { messagingModule } from './messaging.module.js';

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
    insightsModule,
    ingestionModule,
    AppGraphQLModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
