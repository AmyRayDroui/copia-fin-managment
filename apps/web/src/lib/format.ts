import type { Locale } from '@hl/i18n';
import { shiftMonth } from '@hl/budgeting';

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

/** Short enough for an axis: "₪1.2M". */
export function formatCompact(value: number, locale: Locale): string {
  return new Intl.NumberFormat(intlTag(locale), {
    style: 'currency',
    currency: DEFAULT_CURRENCY,
    notation: 'compact',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

/** `fraction` 0..1 -> "37%". */
export function formatPercent(fraction: number, locale: Locale): string {
  return new Intl.NumberFormat(intlTag(locale), {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(fraction);
}

/** `YYYY-MM` -> "Dec" / "December". Pure UTC so the server's timezone never shifts the month. */
export function monthLabel(
  month: string,
  locale: Locale,
  style: 'short' | 'long' = 'short',
): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(intlTag(locale), {
    month: style,
    timeZone: 'UTC',
  }).format(Date.UTC(y, m - 1, 1));
}

/** The year of a `YYYY-MM` month, locale-formatted. */
export function monthYear(month: string, locale: Locale): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(intlTag(locale), {
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(y, m - 1, 1));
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

/** An exact signed amount for ledger rows: cents shown, minus sign kept (unlike the dashboard's whole units). */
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

/** `YYYY-MM-DD` (or an ISO timestamp) -> "16 Dec 2026", the calendar day as stored, whatever the timezone. */
export function formatDay(day: string, locale: Locale): string {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number) as [
    number,
    number,
    number,
  ];
  return new Intl.DateTimeFormat(intlTag(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(y, m - 1, d));
}

/** An ISO timestamp -> a short date and time in the user's timezone. */
export function formatDateTime(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(intlTag(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/** Keeps a name's own direction, so a number after it does not join it in the other language. */
export const isolate = (name: string) => `\u2068${name}\u2069`;
