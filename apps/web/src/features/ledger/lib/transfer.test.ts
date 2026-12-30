import { describe, expect, it } from 'vitest';
import { accountValue, pairValue, transferTarget } from './transfer';

describe('transferTarget', () => {
  it('turns the choice into markTransfer arguments', () => {
    expect(transferTarget(pairValue('t:1'))).toEqual({ pairWithId: 't:1' });
    expect(transferTarget(accountValue('a1'))).toEqual({
      counterpartAccountId: 'a1',
    });
    expect(transferTarget('')).toEqual({});
  });
});
