import { round2 } from '@hl/money';

export const MAX_GOAL_NAME = 100;

/**
 * What to put aside each month to get there: nothing once it is met, null without a date. The
 * month of the target date counts, this one does not; when it is due now, all of it.
 */
export function neededPerMonth(
  target: number,
  saved: number,
  targetDate: string | null,
  today: string,
): number | null {
  if (saved >= target) return 0;
  if (!targetDate) return null;
  const months = (d: string) =>
    Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  const left = Math.max(1, months(targetDate) - months(today));
  // Rounded up: paying it every month really gets there.
  return Math.ceil(Math.round((target - saved) * 100) / left) / 100;
}

/** 0 to 1, for a progress bar. */
export const progress = (target: number, saved: number): number =>
  Math.min(1, Math.max(0, round2(saved) / target));
