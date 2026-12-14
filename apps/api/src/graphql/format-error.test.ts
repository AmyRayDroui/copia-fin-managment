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
});
