import { describe, expect, it } from 'vitest';
import { validateEnv as validate } from './env.js';

const DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
const validateEnv = (env: Record<string, unknown>) =>
  validate({ DATABASE_URL, ...env });

describe('validateEnv', () => {
  it('applies defaults', () => {
    expect(validateEnv({})).toEqual({
      NODE_ENV: 'development',
      LOG_LEVEL: 'info',
      DATABASE_URL,
      RABBITMQ_URL: 'amqp://hl:hl@localhost:5672',
      UPLOAD_DIR: '../../uploads',
      IMPORT_MAX_ATTEMPTS: 3,
      IMPORT_BACKOFF_MS: 5000,
      IMPORT_PREFETCH: 2,
      IMPORT_FILE_RETENTION_HOURS: 24,
      IMPORT_CLEANUP_INTERVAL_MINUTES: 60,
      BILLS_INTERVAL_MINUTES: 360,
      CONNECTIONS_INTERVAL_SECONDS: 60,
    });
  });

  it('coerces numeric strings', () => {
    expect(
      validateEnv({ IMPORT_MAX_ATTEMPTS: '5', IMPORT_PREFETCH: '4' }),
    ).toMatchObject({ IMPORT_MAX_ATTEMPTS: 5, IMPORT_PREFETCH: 4 });
  });

  it.each([
    [{ DATABASE_URL: '' }],
    [{ IMPORT_MAX_ATTEMPTS: '0' }],
    [{ IMPORT_PREFETCH: 'many' }],
    [{ LOG_LEVEL: 'loud' }],
    [{ CONNECTIONS_KEY: 'too-short' }],
    [{ IMPORT_FILE_RETENTION_HOURS: '-1' }],
  ])('fails fast on invalid env %j', (env) => {
    expect(() => validateEnv(env)).toThrow(/Invalid environment/);
  });

  it('takes a connections key of 32 bytes, and an empty one as none', () => {
    const key = Buffer.alloc(32, 7).toString('base64');
    expect(validateEnv({ CONNECTIONS_KEY: key }).CONNECTIONS_KEY).toBe(key);
    expect(
      validateEnv({ CONNECTIONS_KEY: '' }).CONNECTIONS_KEY,
    ).toBeUndefined();
  });

  it('requires DATABASE_URL', () => {
    expect(() => validate({})).toThrow(/DATABASE_URL/);
  });
});
