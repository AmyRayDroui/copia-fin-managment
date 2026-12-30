import { shiftMonth } from '@hl/budgeting';
import type { Locale } from '@hl/i18n';

// Same rules as the web app's lib/format.ts, minus the `timeZone` option (Hermes' Intl
// implementation is the least certain there): calendar days are built as LOCAL dates, so the
// formatted month/day is the stored one whatever the device's timezone.

/** Single-currency dashboard (SPEC §14); accounts store a currency, display assumes this one. */
export const DEFAULT_CURRENCY = 'ILS';

/** BCP 47 tag used for number/date formatting (Israeli conventions for both languages). */
export const intlTag = (locale: Locale) =>
  locale === 'he' ? 'he-IL' : 'en-IL';

/** Whole currency units, as in the design: cents are stored and summed exactly, just not shown. */
export function formatMoney(
  value: number,
  locale: Locale,
  currency = DEFAULT_CURRENCY,
): string {
  return new Intl.NumberFormat(intlTag(locale), {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

/**
 * Short enough for an axis: "1.2M". By hand: the phones' own `notation: 'compact'` may be missing,
 * and would then print every digit.
 */
export function formatCompact(value: number, locale: Locale): string {
  const [size, suffix] =
    Math.abs(value) >= 1e6
      ? [1e6, 'M']
      : Math.abs(value) >= 1e3
        ? [1e3, 'K']
        : [1, ''];
  const short = new Intl.NumberFormat(intlTag(locale), {
    maximumFractionDigits: 2,
  }).format(value / size);
  return `${short}${suffix}`;
}

/** An exact signed amount for ledger rows: cents shown, minus sign kept. */
export function formatAmount(
  value: number,
  locale: Locale,
  currency = DEFAULT_CURRENCY,
): string {
  return new Intl.NumberFormat(intlTag(locale), {
    style: 'currency',
    currency,
  }).format(value);
}

/** `fraction` 0..1 -> "37%". */
export function formatPercent(fraction: number, locale: Locale): string {
  return new Intl.NumberFormat(intlTag(locale), {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(fraction);
}

const parts = (day: string) =>
  day.slice(0, 10).split('-').map(Number) as [number, number, number];

/** `YYYY-MM` -> "Dec" / "December". */
export function monthLabel(
  month: string,
  locale: Locale,
  style: 'short' | 'long' = 'short',
): string {
  const [y, m] = parts(`${month}-01`);
  return new Intl.DateTimeFormat(intlTag(locale), { month: style }).format(
    new Date(y, m - 1, 1),
  );
}

/** The year of a `YYYY-MM` month, locale-formatted. */
export function monthYear(month: string, locale: Locale): string {
  const [y, m] = parts(`${month}-01`);
  return new Intl.DateTimeFormat(intlTag(locale), { year: 'numeric' }).format(
    new Date(y, m - 1, 1),
  );
}

/** `YYYY-MM-DD` (or an ISO timestamp) -> "16 Dec 2026", the calendar day as stored. */
export function formatDay(day: string, locale: Locale): string {
  const [y, m, d] = parts(day);
  return new Intl.DateTimeFormat(intlTag(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(y, m - 1, d));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The `YYYY-MM` of `now` in the user's own timezone. */
export const currentMonth = (now: Date): string =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;

/** Today as `YYYY-MM-DD`, in the user's own timezone. */
export const today = (now: Date): string =>
  `${currentMonth(now)}-${pad(now.getDate())}`;

/** The last `count` months ending at `now`'s month, oldest first. */
export function recentMonths(now: Date, count: number): string[] {
  const last = currentMonth(now);
  return Array.from({ length: count }, (_, i) =>
    shiftMonth(last, i + 1 - count),
  );
}

/** Keeps a name's own direction, so a number after it does not join it in the other language. */
export const isolate = (name: string) => `\u2068${name}\u2069`;
