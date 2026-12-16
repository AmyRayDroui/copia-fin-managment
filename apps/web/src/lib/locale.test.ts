import { describe, expect, it } from 'vitest';
import {
  fromAcceptLanguage,
  LOCALE_COOKIE,
  localeCookie,
  resolveLocale,
} from './locale';

describe('fromAcceptLanguage', () => {
  it('picks the best supported language by q-value', () => {
    expect(fromAcceptLanguage('fr;q=0.9, he-IL;q=0.8, en;q=0.5')).toBe('he');
    expect(fromAcceptLanguage('en-US,en;q=0.9,he;q=0.8')).toBe('en');
  });

  it('ignores unsupported, empty and q=0 entries', () => {
    expect(fromAcceptLanguage('fr, de;q=0.8')).toBeUndefined();
    expect(fromAcceptLanguage('he;q=0, en;q=0.1')).toBe('en');
    expect(fromAcceptLanguage('')).toBeUndefined();
    expect(fromAcceptLanguage(null)).toBeUndefined();
    expect(fromAcceptLanguage(undefined)).toBeUndefined();
    expect(fromAcceptLanguage(' , ;q=1')).toBeUndefined();
  });
});

describe('resolveLocale', () => {
  it('prefers the cookie, then the browser, then English', () => {
    expect(resolveLocale({ cookie: 'he', acceptLanguage: 'en' })).toBe('he');
    expect(resolveLocale({ cookie: 'xx', acceptLanguage: 'he' })).toBe('he');
    expect(resolveLocale({ acceptLanguage: 'fr' })).toBe('en');
    expect(resolveLocale({})).toBe('en');
  });
});

describe('localeCookie', () => {
  it('is a year-long, site-wide, same-site cookie', () => {
    expect(localeCookie('he')).toBe(
      `${LOCALE_COOKIE}=he; Path=/; Max-Age=31536000; SameSite=Lax`,
    );
  });
});
