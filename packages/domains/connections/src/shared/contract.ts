import { z } from 'zod';

// Version 1 of what connected household apps say to each other (docs/connections.md). Amounts are
// decimal strings with a currency; days are YYYY-MM-DD.

export const SPEC_VERSION = '1';
export const TRIP_COMPLETED = 'shopping.trip_completed';
export const BILL_DUE = 'finance.bill_due';
/** Who we are, and who we talk to. */
export const SOURCE = 'copia';
export const PEER_SOURCE = 'household-chores';

const isDay = (s: string) => {
  const d = new Date(s);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isDay);
const money = z.object({
  amount: z.string().regex(/^\d{1,12}\.\d{2}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

/** Fields we do not know are ignored: adding one is not a new version. */
export const envelope = z.object({
  specversion: z.string(),
  id: z.uuid(),
  type: z.string(),
  source: z.string(),
  data: z.unknown(),
});
export const tripCompleted = z.object({
  tripRef: z.string().min(1).max(100),
  date: day,
  store: z.string().max(200).optional(),
  total: money,
});

export interface BillDue {
  /** One due date of one bill. */
  billRef: string;
  name: string;
  dueDate: string;
  status: 'due' | 'paid' | 'cancelled';
  expected?: { amount: string; currency: string };
}

export const pairRequest = z.object({
  code: z.string().max(100),
  callbackUrl: z.string().max(500),
  source: z.literal(PEER_SOURCE).optional(),
});
export const pairResponse = z.object({
  // It becomes part of an address and a key in our database.
  linkId: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
  secret: z.string().min(16).max(500),
});
