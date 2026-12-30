import { describe, expect, it } from 'vitest';
import {
  inviteLink,
  inviteToken,
  isColor,
  isCurrency,
  parsePriority,
} from './forms';

describe('settings form parsing', () => {
  it('parses a priority as an integer within the server range', () => {
    expect(parsePriority('0')).toBe(0);
    expect(parsePriority('100000')).toBe(100_000);
    for (const bad of ['', '-1', '1.5', '100001', 'x'])
      expect(parsePriority(bad)).toBeUndefined();
  });

  it('validates currency codes and colours', () => {
    expect(isCurrency('ils')).toBe(true);
    expect(isCurrency('ILSX')).toBe(false);
    expect(isColor('#a1B2c3')).toBe(true);
    expect(isColor('red')).toBe(false);
  });

  it('round-trips an invite link and also takes a bare token', () => {
    const link = inviteLink('https://app.test', 'tok/en+1');
    expect(link).toBe('https://app.test/settings?invite=tok%2Fen%2B1');
    expect(inviteToken(link)).toBe('tok/en+1');
    expect(inviteToken('  plain-token  ')).toBe('plain-token');
    expect(inviteToken('https://app.test/settings')).toBe(
      'https://app.test/settings',
    );
  });
});
