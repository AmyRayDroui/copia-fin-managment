import { describe, expect, it } from 'vitest';
import { validateEnv as validate } from './env.js';

const DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
const validateEnv = (env: Record<string, unknown>) =>
  validate({ DATABASE_URL, ...env });

describe('validateEnv', () => {
  it('applies defaults', () => {
    expect(validateEnv({})).toEqual({
      NODE_ENV: 'development',
      PORT: 4000,
      LOG_LEVEL: 'info',
      DATABASE_URL,
      RABBITMQ_URL: 'amqp://hl:hl@localhost:5672',
      UPLOAD_DIR: '../../uploads',
      FAKE_AUTH_SECRET: 'hl-dev-fake-auth-secret',
    });
  });

  it('accepts valid values and coerces PORT from a string', () => {
    expect(
      validateEnv({
        NODE_ENV: 'production',
        PORT: '8080',
        LOG_LEVEL: 'silent',
      }),
    ).toMatchObject({
      NODE_ENV: 'production',
      PORT: 8080,
      LOG_LEVEL: 'silent',
    });
  });

  it('accepts every documented NODE_ENV and LOG_LEVEL', () => {
    for (const NODE_ENV of ['development', 'test', 'production']) {
      expect(validateEnv({ NODE_ENV }).NODE_ENV).toBe(NODE_ENV);
    }
    for (const LOG_LEVEL of [
      'fatal',
      'error',
      'warn',
      'info',
      'debug',
      'trace',
      'silent',
    ]) {
      expect(validateEnv({ LOG_LEVEL }).LOG_LEVEL).toBe(LOG_LEVEL);
    }
  });

  it('accepts the PORT boundaries 1 and 65535', () => {
    expect(validateEnv({ PORT: 1 }).PORT).toBe(1);
    expect(validateEnv({ PORT: '65535' }).PORT).toBe(65535);
  });

  it('strips unknown variables', () => {
    expect(validateEnv({ PATH: '/bin', SECRET: 'x' })).not.toHaveProperty(
      'PATH',
    );
  });

  it('fails fast on a bad value', () => {
    expect(() => validateEnv({ PORT: 'abc' })).toThrow(
      /Invalid environment[\s\S]*PORT/,
    );
  });

  it.each([
    ['PORT 0', { PORT: '0' }, 'PORT'],
    ['PORT 65536', { PORT: 65536 }, 'PORT'],
    ['PORT negative', { PORT: -1 }, 'PORT'],
    ['PORT fractional', { PORT: '80.5' }, 'PORT'],
    ['PORT NaN', { PORT: NaN }, 'PORT'],
    ['PORT Infinity', { PORT: 'Infinity' }, 'PORT'],
    ['NODE_ENV unknown', { NODE_ENV: 'staging' }, 'NODE_ENV'],
    ['NODE_ENV wrong case', { NODE_ENV: 'Production' }, 'NODE_ENV'],
    ['LOG_LEVEL unknown', { LOG_LEVEL: 'verbose' }, 'LOG_LEVEL'],
    ['LOG_LEVEL null', { LOG_LEVEL: null }, 'LOG_LEVEL'],
  ])('rejects %s', (_, env, name) => {
    expect(() => validateEnv(env)).toThrow(
      new RegExp(`Invalid environment[\\s\\S]*${name}`),
    );
  });

  it('reports every invalid variable at once', () => {
    let message = '';
    try {
      validateEnv({ PORT: 'x', NODE_ENV: 'y', LOG_LEVEL: 'z' });
    } catch (e) {
      message = (e as Error).message;
    }
    for (const name of ['PORT', 'NODE_ENV', 'LOG_LEVEL']) {
      expect(message).toContain(name);
    }
  });

  it('requires DATABASE_URL', () => {
    expect(() => validate({})).toThrow(/DATABASE_URL/);
  });

  it('parses the auth settings; empty values count as unset', () => {
    expect(
      validateEnv({
        AUTH_PROVIDER: 'clerk',
        CLERK_JWT_KEY: 'pem',
        CLERK_AUTHORIZED_PARTIES: 'http://a.test, http://b.test,',
        CLERK_AUDIENCE: '',
      }),
    ).toMatchObject({
      AUTH_PROVIDER: 'clerk',
      CLERK_JWT_KEY: 'pem',
      CLERK_AUTHORIZED_PARTIES: ['http://a.test', 'http://b.test'],
      CLERK_AUDIENCE: undefined,
    });
    expect(validateEnv({ AUTH_PROVIDER: '' }).AUTH_PROVIDER).toBeUndefined();
    expect(
      validateEnv({ CORS_ORIGINS: 'http://a.test, http://b.test' }),
    ).toMatchObject({ CORS_ORIGINS: ['http://a.test', 'http://b.test'] });
    expect(validateEnv({ CORS_ORIGINS: '' }).CORS_ORIGINS).toBeUndefined();
    expect(() => validateEnv({ AUTH_PROVIDER: 'okta' })).toThrow(
      /AUTH_PROVIDER/,
    );
  });
});
