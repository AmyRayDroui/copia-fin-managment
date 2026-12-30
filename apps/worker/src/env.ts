import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  DATABASE_URL: z.string().min(1),
  RABBITMQ_URL: z.string().min(1).default('amqp://hl:hl@localhost:5672'),
  // Shared with the API (same volume). The dev default is the repo-root `uploads/` (gitignored) for both apps.
  UPLOAD_DIR: z.string().min(1).default('../../uploads'),
  // Total delivery attempts per import before it is dead-lettered to `imports.dlq` (SPEC §8.5).
  IMPORT_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  IMPORT_BACKOFF_MS: z.coerce.number().int().min(0).default(5000),
  IMPORT_PREFETCH: z.coerce.number().int().min(1).max(50).default(2),
  IMPORT_FILE_RETENTION_HOURS: z.coerce.number().positive().default(24),
  // 0 disables the uploaded-file cleanup timer.
  IMPORT_CLEANUP_INTERVAL_MINUTES: z.coerce.number().min(0).default(60),
  // Connected apps: the same key as the API; without it nothing is sent (docs/connections.md).
  CONNECTIONS_KEY: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, {
        message: 'must be 32 bytes in base64 (openssl rand -base64 32)',
      })
      .optional(),
  ),
  // How often events that did not arrive are looked at again; 0 disables sending on a timer.
  CONNECTIONS_INTERVAL_SECONDS: z.coerce.number().min(0).default(60),
  // How often bills are planned 60 days ahead; 0 disables it. Running it often is harmless.
  BILLS_INTERVAL_MINUTES: z.coerce.number().min(0).default(360),
});

export type Env = z.infer<typeof schema>;

/** Throws (so the worker fails fast at boot) when the environment is invalid. */
export function validateEnv(config: Record<string, unknown>): Env {
  const result = schema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
