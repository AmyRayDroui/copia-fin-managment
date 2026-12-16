import { z } from 'zod';

// Empty values (`CLERK_JWT_KEY=` in .env) count as unset.
const unset = (v: unknown) => (v === '' ? undefined : v);
const text = z.preprocess(unset, z.string().optional());
const csv = z.preprocess(
  unset,
  z
    .string()
    .optional()
    .transform((v) =>
      v
        ?.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
);

const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  DATABASE_URL: z.string().min(1),
  RABBITMQ_URL: z.string().min(1).default('amqp://hl:hl@localhost:5672'),
  // Uploaded files go here; the worker must see the same directory (a shared volume in Docker).
  // The dev default is the repo-root `uploads/` (gitignored) for both apps.
  UPLOAD_DIR: z.string().min(1).default('../../uploads'),
  // Default: `clerk` in production, `fake` elsewhere (the fake refuses to run in production).
  AUTH_PROVIDER: z.preprocess(unset, z.enum(['fake', 'clerk']).optional()),
  // Throwaway dev/test/CI signing secret for FakeAuthProvider.
  FAKE_AUTH_SECRET: z.string().min(1).default('hl-dev-fake-auth-secret'),
  CLERK_JWT_KEY: text,
  CLERK_AUTHORIZED_PARTIES: csv,
  CLERK_AUDIENCE: csv,
  // Browser origins allowed to call the API cross-origin (the web app in dev). Unset = no CORS.
  CORS_ORIGINS: csv,
});

export type Env = z.infer<typeof schema>;

/** Throws (so the app fails fast at boot) when the environment is invalid. */
export function validateEnv(config: Record<string, unknown>): Env {
  const result = schema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
