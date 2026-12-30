import { sum } from '@hl/money';

/** How far apart the two sides of a suggested pair may be. */
export const PAIR_WINDOW_DAYS = 4;
/** A card is paid up to this many days after its last statement day. */
export const PAYMENT_DELAY_DAYS = 15;
/** The same, for a statement imported as one file, whose last purchase can be well before its end. */
export const FILE_DELAY_DAYS = 45;
/** One purchase that equals a debit is a coincidence, not a statement. */
export const MIN_CHARGES = 2;

const DAY = 86_400_000;
const time = (day: string) => Date.parse(day);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The same day one month earlier, or that month's last day. */
export function monthBefore(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return dayOf(Date.UTC(y, m - 2, Math.min(d, last)));
}

export interface Pair {
  out: string;
  into: string;
}

/** Keeps the best pairs first (the input's order) and uses every row once at most. */
export function oneToOne<T extends Pair>(pairs: readonly T[]): T[] {
  const used = new Set<string>();
  return pairs.filter(({ out, into }) => {
    if (used.has(out) || used.has(into)) return false;
    used.add(out).add(into);
    return true;
  });
}

/** Money that left an account that is not a card. `amount` is negative. */
export interface Debit {
  id: string;
  accountId: string;
  date: string;
  amount: number;
}
/** A card's rows of one day, or of one imported file. */
export interface CardDay {
  accountId: string;
  date: string;
  total: number;
  count: number;
}
export interface CardFile {
  accountId: string;
  importJobId: string;
  from: string;
  to: string;
  total: number;
  count: number;
}
export interface Settlement {
  debit: Debit;
  accountId: string;
  count: number;
  from: string;
  to: string;
}

/**
 * Debits that equal one card statement to the cent. The statement is either one imported file, or a
 * month of purchases ending shortly before the debit (the shortest delay wins).
 */
export function findSettlements(
  debits: readonly Debit[],
  files: readonly CardFile[],
  days: readonly CardDay[],
): Settlement[] {
  const usedFiles = new Set<string>();
  const byCard = new Map<string, CardDay[]>();
  for (const d of days)
    byCard.set(d.accountId, [...(byCard.get(d.accountId) ?? []), d]);

  const fromFile = (debit: Debit): Settlement | undefined => {
    const file = files
      .filter((f) => {
        const delay = (time(debit.date) - time(f.to)) / DAY;
        return (
          f.total === debit.amount &&
          f.count >= MIN_CHARGES &&
          f.accountId !== debit.accountId &&
          !usedFiles.has(f.importJobId) &&
          delay >= 0 &&
          delay <= FILE_DELAY_DAYS
        );
      })
      .sort((a, b) => b.to.localeCompare(a.to))[0];
    if (!file) return undefined;
    usedFiles.add(file.importJobId);
    const { accountId, count, from, to } = file;
    return { debit, accountId, count, from, to };
  };

  const fromMonth = (debit: Debit): Settlement | undefined => {
    for (let delay = 0; delay <= PAYMENT_DELAY_DAYS; delay++) {
      const end = dayOf(time(debit.date) - delay * DAY);
      const start = monthBefore(end); // the day before the statement begins
      for (const [accountId, all] of byCard) {
        if (accountId === debit.accountId) continue;
        const inside = all.filter((d) => d.date > start && d.date <= end);
        const count = inside.reduce((n, d) => n + d.count, 0);
        if (
          count >= MIN_CHARGES &&
          sum(inside.map((d) => d.total)) === debit.amount
        ) {
          const dates = inside.map((d) => d.date).sort();
          return {
            debit,
            accountId,
            count,
            from: dates[0]!,
            to: dates.at(-1)!,
          };
        }
      }
    }
    return undefined;
  };

  return debits.flatMap((d) => fromFile(d) ?? fromMonth(d) ?? []);
}
