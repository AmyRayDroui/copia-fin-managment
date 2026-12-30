/** Everything here is calendar arithmetic on `YYYY-MM-DD` strings in UTC, never the server's timezone. */
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

export const isDay = (s: string): boolean =>
  /^(?:19|20|21)\d{2}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;

export const shiftDays = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** `dayOfMonth` of the month `months` after the one `day` is in, or that month's last day. */
export function dayInMonth(
  day: string,
  months: number,
  dayOfMonth: number,
): string {
  const [y, m] = day.split('-').map(Number) as [number, number];
  const i = y * 12 + (m - 1) + months;
  const [year, month] = [Math.floor(i / 12), (i % 12) + 1];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(Math.min(dayOfMonth, last))}`;
}

export interface Schedule {
  /** The first due date. */
  startsOn: string;
  /** 1..31; a shorter month uses its last day. */
  dayOfMonth: number;
  /** 1 = monthly, 3 = quarterly, 12 = yearly. */
  everyMonths: number;
  /** Last day a bill can be due; null = no end. */
  endsOn: string | null;
}

/** Due dates between `from` and `to`, both inclusive, oldest first. */
export function dueDates(s: Schedule, from: string, to: string): string[] {
  const out: string[] = [];
  const end = s.endsOn && s.endsOn < to ? s.endsOn : to;
  for (let k = 0; ; k += s.everyMonths) {
    const due = dayInMonth(s.startsOn, k, s.dayOfMonth);
    if (due > end) return out;
    if (due >= from) out.push(due);
  }
}
