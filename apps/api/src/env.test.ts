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

  it('fails fast on a bad value', () => {
    expect(() => validateEnv({ PORT: 'abc' })).toThrow(
      /Invalid environment[\s\S]*PORT/,
    );
  });
});
