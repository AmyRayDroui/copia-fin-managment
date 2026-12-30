import { parseAmount } from '@hl/money';
import { dayInMonth, isDay, type Schedule } from './schedule.js';
import { isShortMonthEnd } from './view.js';

/** The fields of a bill, as `createBill` and `updateBill` take them. */
export interface BillFields extends Schedule {
  name: string;
  accountId: string | null;
  categoryId: string | null;
  expectedAmount: number;
  isEstimate: boolean;
  matchPattern: string | null;
}
/** What a form edits. Empty text = not set. */
export interface BillForm {
  name: string;
  amount: string;
  isEstimate: boolean;
  everyMonths: number;
  startsOn: string;
  /** Only asked when `startsOn` is the last day of a shorter month. */
  lastDay: boolean;
  endsOn: string;
  accountId: string;
  categoryId: string;
  matchPattern: string;
}

/** `from`: the bill being edited, or a suggestion (which has no end). */
export const toBillForm = (
  from: (Omit<BillFields, 'endsOn'> & { endsOn?: string | null }) | undefined,
  today: string,
): BillForm => ({
  name: from?.name ?? '',
  amount: from ? String(from.expectedAmount) : '',
  isEstimate: from?.isEstimate ?? false,
  everyMonths: from?.everyMonths ?? 1,
  startsOn: from?.startsOn ?? today,
  lastDay: from ? from.dayOfMonth > Number(from.startsOn.slice(8)) : false,
  endsOn: from?.endsOn ?? '',
  accountId: from?.accountId ?? '',
  categoryId: from?.categoryId ?? '',
  matchPattern: from?.matchPattern ?? '',
});

/** Undefined while something required is missing or wrong. */
export function fromBillForm(
  form: BillForm,
  /** The bill's own day, so a 30th in February is not turned into a 31st. */
  before?: Pick<BillFields, 'dayOfMonth'>,
): BillFields | undefined {
  const expectedAmount = parseAmount(form.amount);
  const name = form.name.trim();
  if (!name || !expectedAmount || !isDay(form.startsOn)) return undefined;
  if (form.endsOn && !(isDay(form.endsOn) && form.endsOn >= form.startsOn))
    return undefined;
  const last = form.lastDay && isShortMonthEnd(form.startsOn);
  const own = Number(form.startsOn.slice(8));
  const kept = before?.dayOfMonth ?? 31;
  return {
    name,
    expectedAmount,
    isEstimate: form.isEstimate,
    everyMonths: form.everyMonths,
    startsOn: form.startsOn,
    dayOfMonth: !last
      ? own
      : kept > own && dayInMonth(form.startsOn, 0, kept) === form.startsOn
        ? kept
        : 31,
    endsOn: form.endsOn || null,
    accountId: form.accountId || null,
    categoryId: form.categoryId || null,
    matchPattern: form.matchPattern.trim() || null,
  };
}
