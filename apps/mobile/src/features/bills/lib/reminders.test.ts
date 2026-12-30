import { describe, expect, it } from 'vitest';
import { createI18n, translator } from '../../../lib/i18n/create';
import {
  createReminderSync,
  isReminder,
  MAX_REMINDERS,
  planReminders,
  type Reminder,
  type ReminderPort,
} from './reminders';

const t = translator(createI18n('en'));
const now = new Date(2027, 0, 10, 12);
const bill = (over = {}) => ({
  id: 'o1',
  dueDate: '2027-01-20',
  status: 'due',
  bill: { name: 'Demo Power', expectedAmount: 310 },
  ...over,
});

describe('planReminders', () => {
  it('reminds before the due date, and again when it is 3 days late', () => {
    expect(planReminders([bill()], 1, now, t)).toEqual([
      {
        id: 'bill:o1:due',
        at: new Date(2027, 0, 19, 9),
        title: 'Demo Power',
        body: 'Due tomorrow',
      },
      {
        id: 'bill:o1:late',
        at: new Date(2027, 0, 23, 9),
        title: 'Demo Power',
        body: '3 days late. If it was paid, import the latest statement or mark it as paid.',
      },
    ]);
    expect(planReminders([bill()], 0, now, t)[0]).toMatchObject({
      at: new Date(2027, 0, 20, 9),
      body: 'Due today',
    });
    const he = translator(createI18n('he'));
    expect(planReminders([bill()], 3, now, he)[0]!.body).toBe(
      'לתשלום בעוד 3 ימים',
    );
  });

  it('never shows an amount', () => {
    expect(JSON.stringify(planReminders([bill()], 1, now, t))).not.toContain(
      '310',
    );
  });

  it('leaves out what is paid, skipped or past, and everything when it is off', () => {
    const rows = [
      bill({ status: 'paid' }),
      bill({ status: 'skipped' }),
      bill({ dueDate: '2027-01-01' }),
    ];
    expect(planReminders(rows, 1, now, t)).toEqual([]);
    expect(planReminders([bill()], null, now, t)).toEqual([]);
    // Due today, after nine: only the late one is still to come.
    const today = bill({ dueDate: '2027-01-10' });
    expect(planReminders([today], 0, now, t).map((r) => r.id)).toEqual([
      'bill:o1:late',
    ]);
  });

  it('keeps the soonest when there are more than the phone takes', () => {
    const many = Array.from({ length: 50 }, (_, i) =>
      bill({ id: `o${i}`, dueDate: `2027-0${2 + (i % 5)}-10` }),
    );
    const plan = planReminders(many, 1, now, t);
    expect(plan).toHaveLength(MAX_REMINDERS);
    expect(plan[0]!.at).toEqual(new Date(2027, 1, 9, 9));
    expect(plan.at(-1)!.at < new Date(2027, 5, 1)).toBe(true);
  });
});

describe('createReminderSync', () => {
  const reminder = (id: string): Reminder => ({
    id: `bill:${id}`,
    at: new Date(2027, 0, 19, 9),
    title: id,
    body: '',
  });
  /** A phone where everything takes a moment, so that two runs could get in each other's way. */
  function phone(initial: string[] = []) {
    const pending = [...initial];
    const wait = () => new Promise((r) => setTimeout(r, 1));
    let calls = 0;
    let broken = false;
    const port: ReminderPort = {
      scheduled: async () => {
        await wait();
        return [...pending];
      },
      cancel: async (id) => {
        await wait();
        pending.splice(pending.indexOf(id), 1);
      },
      schedule: async (r) => {
        calls++;
        await wait();
        if (broken) throw new Error('no permission');
        pending.push(r.id);
      },
    };
    return {
      pending,
      port,
      calls: () => calls,
      break: (b: boolean) => (broken = b),
    };
  }

  it('schedules each reminder once, however often it runs', async () => {
    const { pending, port, calls } = phone(['bill:old', 'something-else']);
    const sync = createReminderSync(port);
    const plan = [reminder('a'), reminder('b')];
    await Promise.all([sync(plan), sync([reminder('a')]), sync(plan)]);
    expect(pending).toEqual(['something-else', 'bill:a', 'bill:b']);
    const before = calls();
    await sync([...plan]);
    expect(calls()).toBe(before);
    // Another start of the app: nothing in memory, the phone still has them.
    await createReminderSync(port)(plan);
    expect(pending.filter(isReminder)).toEqual(['bill:a', 'bill:b']);
    await sync([]);
    expect(pending).toEqual(['something-else']);
  });

  it('tries again after a failure', async () => {
    const p = phone();
    const sync = createReminderSync(p.port);
    p.break(true);
    await sync([reminder('a')]);
    expect(p.pending).toEqual([]);
    p.break(false);
    await sync([reminder('a')]);
    expect(p.pending).toEqual(['bill:a']);
  });
});
