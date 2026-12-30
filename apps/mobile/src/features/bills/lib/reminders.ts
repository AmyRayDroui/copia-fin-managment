import { daysBetween, shiftDays } from '@hl/bills';

type T = (key: string, values?: Record<string, string | number>) => string;

/** What the settings offer, in days before the due date. */
export const REMINDER_CHOICES = [0, 1, 3, 7] as const;
export const REMINDER_HOUR = 9;
/** A bill that is still not paid this long after its due date is worth a second reminder. */
export const LATE_DAYS = 3;
/** iOS keeps the 64 soonest and drops the rest without a word. */
export const MAX_REMINDERS = 60;
const PREFIX = 'bill:';

export interface Reminder {
  /** The same for the same reminder, so that it can only ever be scheduled once. */
  id: string;
  at: Date;
  title: string;
  body: string;
}

interface Occurrence {
  id: string;
  dueDate: string;
  status: string;
  bill: { name: string };
}

export const isReminder = (id: string) => id.startsWith(PREFIX);

/** This day in the morning, by the phone's clock. */
function morning(day: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, REMINDER_HOUR);
}

/**
 * Everything that should be scheduled from now on; `daysBefore: null` = nothing. Names only: a
 * lock screen is not the place for amounts.
 */
export function planReminders(
  occurrences: readonly Occurrence[],
  daysBefore: number | null,
  now: Date,
  t: T,
): Reminder[] {
  if (daysBefore === null) return [];
  return occurrences
    .filter((o) => o.status === 'due')
    .flatMap(({ id, dueDate, bill }) =>
      [-daysBefore, LATE_DAYS].map((shift): Reminder => {
        const day = shiftDays(dueDate, shift);
        const days = Math.abs(daysBetween(day, dueDate));
        const late = shift > 0;
        return {
          id: `${PREFIX}${id}:${late ? 'late' : 'due'}`,
          at: morning(day),
          title: bill.name,
          body: t(`mobile.reminders.${late ? 'late' : 'due'}`, { days }),
        };
      }),
    )
    .filter((r) => r.at > now)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, MAX_REMINDERS);
}

/** The phone's own scheduler (platform/notifications.ts). */
export interface ReminderPort {
  scheduled(): Promise<string[]>;
  cancel(id: string): Promise<void>;
  schedule(reminder: Reminder): Promise<void>;
}

/**
 * Makes the phone's schedule equal to a plan. One run at a time, in order: two at once could each
 * cancel what the other has just scheduled. A plan that is in place already changes nothing.
 */
export function createReminderSync(port: ReminderPort) {
  let last: Promise<void> = Promise.resolve();
  let inPlace: string | undefined;
  return (plan: readonly Reminder[]): Promise<void> => {
    const run = async () => {
      const wanted = JSON.stringify(plan);
      if (wanted === inPlace) return;
      inPlace = undefined; // until it all worked
      for (const id of (await port.scheduled()).filter(isReminder))
        await port.cancel(id);
      for (const reminder of plan) await port.schedule(reminder);
      inPlace = wanted;
    };
    // A failure is tried again with the next plan; it must not stop the ones after it.
    last = last.then(run).catch(() => undefined);
    return last;
  };
}
