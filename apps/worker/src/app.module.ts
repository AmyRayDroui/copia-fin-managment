import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import {
  billsWorkerModule,
  connectionsWorkerModule,
  ingestionWorkerModule,
} from './domains.module.js';
import { validateEnv, type Env } from './env.js';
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
        pinoHttp: { level: config.get('LOG_LEVEL', { infer: true }) },
      }),
    }),
    messagingModule,
    ingestionWorkerModule,
    billsWorkerModule,
    connectionsWorkerModule,
  ],
})
export class AppModule {}
