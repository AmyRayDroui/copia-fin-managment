import { round2 } from '@hl/money';
import type { Cell } from '../workbook.js';

const NOISE = /[‎‏‪-‮\s]/g;

/** An empty cell: nothing, or only whitespace. */
export const isBlank = (c: Cell | undefined) =>
  c === null || c === undefined || (typeof c === 'string' && c.trim() === '');

/**
 * Money from a number or text; locale-independent. Handles `1,234.56`, `1.234,56`, `12,5`, `(12.34)`,
 * `12.34-`, a leading `-`/`+`/U+2212, and currency symbols. A lone separator followed by exactly
 * three digits (`1,234`) is a thousands separator. Null when it is not a number.
 */
export function parseAmount(cell: Cell): number | null {
  if (typeof cell === 'number')
    return Number.isFinite(cell) ? round2(cell) : null;
  if (typeof cell !== 'string') return null;
  let s = cell
    .replace(NOISE, '')
    .replace(/ש"ח|₪|\$|€|£|nis|ils|usd|eur/gi, '')
    .replace('−', '-');
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) s = s.slice(1);
  if (!/^(\d[\d.,]*|[.,]\d+)$/.test(s)) return null;

  const comma = s.lastIndexOf(',');
  const dot = s.lastIndexOf('.');
  let normalized: string;
  if (comma >= 0 && dot >= 0) {
    const decimal = comma > dot ? ',' : '.';
    const group = decimal === ',' ? '.' : ',';
    normalized = s.split(group).join('').replace(decimal, '.');
  } else if (comma >= 0 || dot >= 0) {
    const sep = comma >= 0 ? ',' : '.';
    const parts = s.split(sep);
    const thousands =
      parts.length > 2 ||
      (parts[1]!.length === 3 &&
        parts[0]!.length >= 1 &&
        parts[0]!.length <= 3 &&
        parts[0] !== '0');
    normalized = thousands ? parts.join('') : `${parts[0]}.${parts[1]}`;
  } else normalized = s;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return negative ? round2(-n) : round2(n);
}

const isDay = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return (
    y >= 1900 &&
    y <= 2100 &&
    t.getUTCFullYear() === y &&
    t.getUTCMonth() === m - 1 &&
    t.getUTCDate() === d
  );
};
const day = (y: number, m: number, d: number) =>
  isDay(y, m, d)
    ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    : null;

/**
 * `YYYY-MM-DD` from a Date (read in UTC), an Excel serial number, `dd/mm/yyyy` (also `.` `-`, 2-digit
 * year) or ISO text. Always day-first: never the US order.
 */
export function parseDate(cell: Cell): string | null {
  if (cell instanceof Date)
    return Number.isNaN(cell.getTime())
      ? null
      : day(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate());
  if (typeof cell === 'number') {
    if (cell < 20000 || cell > 80000) return null;
    return parseDate(new Date(Math.round((cell - 25569) * 86_400_000)));
  }
  if (typeof cell !== 'string') return null;
  const s = cell.replace(NOISE, ' ').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(s);
  if (iso) return day(+iso[1]!, +iso[2]!, +iso[3]!);
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:\s.*)?$/.exec(s);
  if (!dmy) return null;
  const year = dmy[3]!.length === 2 ? 2000 + +dmy[3]! : +dmy[3]!;
  return day(year, +dmy[2]!, +dmy[1]!);
}
