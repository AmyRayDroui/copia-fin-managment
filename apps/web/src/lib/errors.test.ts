import { CombinedGraphQLErrors } from '@apollo/client';
import { describe, expect, it } from 'vitest';
import { errorCode, errorMessageKey } from './errors';

describe('errorCode', () => {
  it('reads extensions.code of the first GraphQL error', () => {
    const error = new CombinedGraphQLErrors({
      errors: [{ message: 'x', extensions: { code: 'INVALID_MONTH' } }],
    });
    expect(errorCode(error)).toBe('INVALID_MONTH');
  });

  it('is undefined for other errors or a missing/odd code', () => {
    expect(errorCode(new Error('network'))).toBeUndefined();
    expect(
      errorCode(new CombinedGraphQLErrors({ errors: [{ message: 'x' }] })),
    ).toBeUndefined();
    expect(
      errorCode(
        new CombinedGraphQLErrors({
          errors: [{ message: 'x', extensions: { code: 5 } }],
        }),
      ),
    ).toBeUndefined();
  });
});

describe('errorCode of the web’s own errors', () => {
  it('reads a string `code` property (a failed upload), nothing else', () => {
    expect(
      errorCode(Object.assign(new Error('x'), { code: 'IMPORT_FILE_TYPE' })),
    ).toBe('IMPORT_FILE_TYPE');
    expect(
      errorCode(Object.assign(new Error('x'), { code: 7 })),
    ).toBeUndefined();
    expect(errorCode(null)).toBeUndefined();
  });
});

describe('errorMessageKey', () => {
  const has = (k: string) => k === 'budgeting.errors.INVALID_MONTH';
  it('finds the owning domain namespace', () => {
    expect(errorMessageKey('INVALID_MONTH', has)).toBe(
      'budgeting.errors.INVALID_MONTH',
    );
  });
  it('is undefined without a code or a translation', () => {
    expect(errorMessageKey(undefined, has)).toBeUndefined();
    expect(errorMessageKey('NOPE', has)).toBeUndefined();
  });
});
