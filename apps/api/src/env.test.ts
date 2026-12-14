import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

describe('validateEnv', () => {
  it('applies defaults', () => {
    expect(validateEnv({})).toEqual({
      NODE_ENV: 'development',
      PORT: 4000,
      LOG_LEVEL: 'info',
    });
  });

  it('accepts valid values and coerces PORT from a string', () => {
    expect(
      validateEnv({
        NODE_ENV: 'production',
        PORT: '8080',
        LOG_LEVEL: 'silent',
      }),
    ).toEqual({ NODE_ENV: 'production', PORT: 8080, LOG_LEVEL: 'silent' });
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
});
