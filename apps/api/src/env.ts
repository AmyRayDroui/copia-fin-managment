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

const connectionsKey = z.preprocess(
  unset,
  z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, {
      message: 'must be 32 bytes in base64 (openssl rand -base64 32)',
    })
    .optional(),
);

/** Shortest signing secret accepted for the fake provider (`openssl rand -hex 32` is 64). */
export const FAKE_AUTH_SECRET_MIN = 32;

const schema = z
  .object({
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
    // Fail closed: `clerk` unless `fake` is asked for by name, whatever NODE_ENV says (a deploy that
    // forgets NODE_ENV must not end up accepting locally signed tokens).
    AUTH_PROVIDER: z.preprocess(
      unset,
      z.enum(['fake', 'clerk']).default('clerk'),
    ),
    // Dev/test/CI signing secret for FakeAuthProvider. No default: it is only read when
    // AUTH_PROVIDER=fake, and then it must be set explicitly (see FAKE_AUTH_SECRET_MIN below).
    FAKE_AUTH_SECRET: text,
    CLERK_JWT_KEY: text,
    CLERK_AUTHORIZED_PARTIES: csv,
    CLERK_AUDIENCE: csv,
    // Connected apps (docs/connections.md): both, or the feature is off. 32 bytes in base64, and the
    // HTTPS address where other apps reach this API.
    CONNECTIONS_KEY: connectionsKey,
    PUBLIC_API_URL: z.preprocess(
      unset,
      z.url({ protocol: /^https$/ }).optional(),
    ),
    // Browser origins allowed to call the API cross-origin (the web app in dev). Unset = no CORS.
    CORS_ORIGINS: csv,
  })
  .superRefine((env, ctx) => {
    if (env.AUTH_PROVIDER !== 'fake') return;
    if (env.NODE_ENV === 'production')
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_PROVIDER'],
        message: 'fake auth must not be enabled in production',
      });
    if ((env.FAKE_AUTH_SECRET?.length ?? 0) < FAKE_AUTH_SECRET_MIN)
      ctx.addIssue({
        code: 'custom',
        path: ['FAKE_AUTH_SECRET'],
        message: `required (at least ${FAKE_AUTH_SECRET_MIN} characters) when AUTH_PROVIDER=fake`,
      });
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
