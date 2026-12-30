import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isSigned, SecretBox, sign } from './crypto.js';

const key = () => randomBytes(32).toString('base64');

describe('SecretBox', () => {
  it('opens only with the same key and for the same link', () => {
    const box = new SecretBox(key());
    const sealed = box.seal('link-1', 'the secret');
    expect(sealed.toString('latin1')).not.toContain('the secret');
    expect(box.open('link-1', new Uint8Array(sealed))).toBe('the secret');
    expect(box.seal('link-1', 'the secret')).not.toEqual(sealed);
    expect(() => box.open('link-2', sealed)).toThrow();
    expect(() => new SecretBox(key()).open('link-1', sealed)).toThrow();
    sealed[sealed.length - 1]! ^= 1;
    expect(() => box.open('link-1', sealed)).toThrow();
    expect(() => box.open('link-1', new Uint8Array())).toThrow(); // disconnected
  });

  it('refuses a short key', () => {
    expect(() => new SecretBox('c2hvcnQ=')).toThrow(/32 bytes/);
  });
});

describe('signatures', () => {
  const body = Buffer.from('{"a":"שלום"}');
  const now = 1_800_000_000_000;
  const at = (seconds: number) => String(now / 1000 + seconds);
  const check = (timestamp?: string, signature?: string, bytes = body) =>
    isSigned('secret', timestamp, signature, bytes, now);

  it('are the HMAC of the time, a dot and the raw body', () => {
    const mac = createHmac('sha256', 'secret')
      .update(Buffer.concat([Buffer.from(`${at(0)}.`), body]))
      .digest('hex');
    expect(sign('secret', at(0), body)).toBe(`v1=${mac}`);
    expect(check(at(0), `v1=${mac}`)).toBe(true);
  });

  it('are good for five minutes', () => {
    for (const [seconds, ok] of [
      [-300, true],
      [-301, false],
      [300, true],
      [301, false],
    ] as const)
      expect(check(at(seconds), sign('secret', at(seconds), body))).toBe(ok);
  });

  it('are refused for another body, time or secret, or when missing', () => {
    const good = sign('secret', at(0), body);
    expect(check(at(0), good, Buffer.from('{}'))).toBe(false);
    expect(check(at(1), good)).toBe(false);
    expect(check(at(0), sign('other', at(0), body))).toBe(false);
    expect(check(at(0), good.slice(0, -1))).toBe(false);
    expect(check(at(0), good.slice(3))).toBe(false);
    expect(check(undefined, good)).toBe(false);
    expect(check(at(0))).toBe(false);
    expect(check('soon', sign('secret', 'soon', body))).toBe(false);
  });
});
