import {
  MESSAGING_URL,
  MessagingModule,
  MessagingService,
} from '@hl/messaging/server';
import type { DynamicModule } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env.js';

// MessagingModule.forRoot takes a literal URL; the app reads it from validated config instead.
// MessagingService connects lazily (first publish), so the API boots without RabbitMQ.
export const messagingModule: DynamicModule = {
  module: MessagingModule,
  providers: [
    {
      provide: MESSAGING_URL,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('RABBITMQ_URL', { infer: true }),
    },
    MessagingService,
  ],
  exports: [MessagingService],
};
