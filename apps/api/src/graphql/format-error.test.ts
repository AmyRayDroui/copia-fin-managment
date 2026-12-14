import { describe, expect, it } from 'vitest';
import { formatError } from './format-error.js';

describe('formatError', () => {
  it('adds a default code', () => {
    expect(formatError({ message: 'boom' }).extensions?.['code']).toBe(
      'INTERNAL_SERVER_ERROR',
    );
  });

  it('keeps an existing code', () => {
    expect(
      formatError({ message: 'no', extensions: { code: 'UNAUTHENTICATED' } })
        .extensions?.['code'],
    ).toBe('UNAUTHENTICATED');
  });

  it('defaults a null code, but keeps other falsy-but-set codes', () => {
    expect(
      formatError({ message: 'x', extensions: { code: null } }).extensions?.[
        'code'
      ],
    ).toBe('INTERNAL_SERVER_ERROR');
    expect(
      formatError({ message: 'x', extensions: { code: '' } }).extensions?.[
        'code'
      ],
    ).toBe('');
  });

  it('preserves message, path, locations and other extensions', () => {
    const input = {
      message: 'bad',
      path: ['a', 0, 'b'],
      locations: [{ line: 1, column: 2 }],
      extensions: { code: 'BAD_USER_INPUT', field: 'amount' },
    };
    expect(formatError(input)).toEqual(input);
  });

  it('does not mutate its input', () => {
    const input = { message: 'x' };
    formatError(input);
    expect(input).toEqual({ message: 'x' });
  });
});
