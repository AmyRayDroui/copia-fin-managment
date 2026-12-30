import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import type { Env } from './env.js';

const app = await NestFactory.create(AppModule, {
  bufferLogs: true,
  rawBody: true, // signatures of connected apps are over the bytes as they came
});
app.useLogger(app.get(Logger));
const config = app.get<ConfigService<Env, true>>(ConfigService);
// Allowlist only (SPEC §10): without CORS_ORIGINS no cross-origin browser call is allowed.
app.enableCors({
  origin: config.get('CORS_ORIGINS', { infer: true }) ?? false,
});
await app.listen(config.get('PORT', { infer: true }));
