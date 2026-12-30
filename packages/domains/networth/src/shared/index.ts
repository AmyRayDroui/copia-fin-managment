import { round2, sum } from '@hl/money';

export const assetKinds = [
  'property',
  'vehicle',
  'savings',
  'investment',
  'pension',
  'other_asset',
] as const;
export const debtKinds = ['loan', 'mortgage', 'other_debt'] as const;
export const holdingKinds = [...assetKinds, ...debtKinds] as const;
export type HoldingKind = (typeof holdingKinds)[number];
export const isDebt = (kind: string): boolean =>
  (debtKinds as readonly string[]).includes(kind);

export const MAX_HOLDING_NAME = 100;
/** Most months of history in one answer. */
export const MAX_MONTHS = 60;

const pad = (n: number) => String(n).padStart(2, '0');

/** Months between two `YYYY-MM`, both included, oldest first. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  for (;;) {
    const month = `${y}-${pad(m)}`;
    if (month > to) return out;
    out.push(month);
    [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
  }
}
/** The last day of a `YYYY-MM` (or of the month a `YYYY-MM-DD` is in). */
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${month.slice(0, 7)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

export interface Valued {
  kind: string;
  /** Sold or paid off: it no longer counts from this day on. */
  closedOn: string | null;
  valuations: readonly { date: string; value: number }[];
}

/** The latest valuation on or before `day`; undefined before the first one and once closed. */
export function valueOn(h: Valued, day: string): number | undefined {
  if (h.closedOn && h.closedOn <= day) return undefined;
  let latest: { date: string; value: number } | undefined;
  for (const v of h.valuations)
    if (v.date <= day && (!latest || v.date > latest.date)) latest = v;
  return latest?.value;
}

export interface NetWorthPoint {
  month: string;
  assets: number;
  debts: number;
  net: number;
}

/** Assets minus debts. An account below zero (a card, an overdraft) is a debt. */
export function netWorthPoint(
  month: string,
  balances: readonly number[],
  holdings: readonly Valued[],
): NetWorthPoint {
  const day = monthEnd(month);
  const owned = balances.filter((b) => b > 0);
  const owed = balances.filter((b) => b < 0).map((b) => -b);
  for (const h of holdings) {
    const value = valueOn(h, day);
    if (value !== undefined) (isDebt(h.kind) ? owed : owned).push(value);
  }
  const [assets, debts] = [sum(owned), sum(owed)];
  return { month, assets, debts, net: round2(assets - debts) };
}

/**
 * One point per month, starting at the first month in which anything is known, so the history does
 * not begin with zeros.
 */
export function netWorthHistory(
  months: readonly string[],
  balancesOn: (day: string) => readonly number[],
  holdings: readonly Valued[],
): NetWorthPoint[] {
  const first = months.findIndex((month) => {
    const day = monthEnd(month);
    return (
      balancesOn(day).length > 0 ||
      holdings.some((h) => valueOn(h, day) !== undefined)
    );
  });
  return first < 0
    ? []
    : months
        .slice(first)
        .map((m) => netWorthPoint(m, balancesOn(monthEnd(m)), holdings));
}

/** Whole months from `day` to `today`; 0 for the same month or a later day. */
export const monthsOld = (day: string, today: string): number =>
  Math.max(0, monthsBetween(day.slice(0, 7), today.slice(0, 7)).length - 1);

export interface LineChart {
  /** Round values with their height. */
  ticks: { value: number; y: number }[];
  points: { x: number; y: number }[];
}

/** Positions in percent: x from the reading side's start, y from the top. */
export function lineChart(values: readonly number[]): LineChart {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  // A flat line still gets some room around it.
  const span = high - low || Math.abs(high) || 1;
  const magnitude = 10 ** Math.floor(Math.log10(span / 2));
  const step =
    [1, 2, 2.5, 5, 10].find((m) => m * magnitude >= span / 2)! * magnitude;
  const bottom = Math.floor(low / step) * step;
  const top = Math.max(Math.ceil(high / step) * step, bottom + step);
  const y = (v: number) => (1 - (v - bottom) / (top - bottom)) * 100;
  const lines = Math.round((top - bottom) / step);
  return {
    ticks: Array.from({ length: lines + 1 }, (_, i) => {
      const value = round2(bottom + i * step);
      return { value, y: y(value) };
    }),
    points: values.map((v, i) => ({
      x: values.length === 1 ? 50 : (i / (values.length - 1)) * 100,
      y: y(v),
    })),
  };
}
