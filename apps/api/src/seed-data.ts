// Pure, deterministic generator for the FAKE demo dataset (SPEC §13). No real data, no I/O.

export const DEMO_CLERK_USER_ID = 'seed_demo_fake_user';
export const SEED_START = { year: 2026, month: 1 };
export const SEED_MONTHS = 12;
export const SEED_PRNG_SEED = 20260101;

export type DemoAccountKey = 'checking' | 'card';
export interface DemoAccount {
  key: DemoAccountKey;
  name: string;
  type: 'bank' | 'card';
}
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { key: 'checking', name: 'DEMO (fake) Checking / חשבון עו״ש', type: 'bank' },
  { key: 'card', name: 'DEMO (fake) Card / כרטיס אשראי', type: 'card' },
];

export interface DemoTransaction {
  account: DemoAccountKey;
  /** YYYY-MM-DD */
  date: string;
  /** Signed, exactly 2 decimals. */
  amount: number;
  description: string;
  /** systemKey of the system category. */
  category: string;
}

/** mulberry32: tiny seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Invented merchants, English and Hebrew.
const SPENDING: {
  category: string;
  account: DemoAccountKey;
  perMonth: number;
  /** [min, max] in whole currency units. */
  range: [number, number];
  merchants: string[];
}[] = [
  {
    category: 'groceries',
    account: 'card',
    perMonth: 8,
    range: [40, 400],
    merchants: ['Demo Market', 'Fake Grocer', 'סופר הדגמה', 'מכולת בדיונית'],
  },
  {
    category: 'dining',
    account: 'card',
    perMonth: 5,
    range: [25, 180],
    merchants: ['Demo Cafe', 'Fictional Pizza', 'קפה הדגמה', 'פלאפל בדיוני'],
  },
  {
    category: 'transport',
    account: 'checking',
    perMonth: 4,
    range: [10, 250],
    merchants: ['Demo Fuel', 'Fake Taxi', 'דלק הדגמה', 'מונית בדיונית'],
  },
  {
    category: 'health',
    account: 'checking',
    perMonth: 1,
    range: [40, 300],
    merchants: ['Demo Pharmacy', 'בית מרקחת הדגמה'],
  },
  {
    category: 'entertainment',
    account: 'card',
    perMonth: 2,
    range: [30, 200],
    merchants: ['Demo Cinema', 'Fake Streaming', 'קולנוע הדגמה'],
  },
  {
    category: 'shopping',
    account: 'card',
    perMonth: 2,
    range: [50, 600],
    merchants: ['Demo Store', 'Fake Fashion', 'חנות הדגמה', 'אופנה בדיונית'],
  },
];

const FIXED: {
  category: string;
  day: number;
  description: string;
  cents: (r: () => number) => number;
}[] = [
  {
    category: 'salary',
    day: 1,
    description: 'Demo Employer salary / משכורת הדגמה',
    cents: (r) => 1_850_000 + Math.floor(r() * 150_000),
  },
  {
    category: 'housing',
    day: 3,
    description: 'Fake landlord rent / שכר דירה בדיוני',
    cents: () => -520_000,
  },
  {
    category: 'utilities',
    day: 10,
    description: 'Demo Electric / חשמל הדגמה',
    cents: (r) => -(25_000 + Math.floor(r() * 20_000)),
  },
  {
    category: 'utilities',
    day: 12,
    description: 'Demo Water / מים הדגמה',
    cents: (r) => -(6_000 + Math.floor(r() * 6_000)),
  },
  {
    category: 'utilities',
    day: 15,
    description: 'Demo Internet / אינטרנט הדגמה',
    cents: () => -9_900,
  },
];

const pad = (n: number) => String(n).padStart(2, '0');

/** Same output on every call: the PRNG is seeded and dates start at a fixed month. */
export function generateTransactions(seed = SEED_PRNG_SEED): DemoTransaction[] {
  const rand = mulberry32(seed);
  const out: DemoTransaction[] = [];
  for (let i = 0; i < SEED_MONTHS; i++) {
    const idx = SEED_START.month - 1 + i;
    const prefix = `${SEED_START.year + Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
    for (const f of FIXED)
      out.push({
        account: 'checking',
        date: `${prefix}-${pad(f.day)}`,
        amount: f.cents(rand) / 100,
        description: f.description,
        category: f.category,
      });
    for (const s of SPENDING)
      for (let n = 0; n < s.perMonth; n++) {
        const merchant = s.merchants[Math.floor(rand() * s.merchants.length)]!;
        const units = s.range[0] + rand() * (s.range[1] - s.range[0]);
        out.push({
          account: s.account,
          date: `${prefix}-${pad(1 + Math.floor(rand() * 28))}`,
          amount: -Math.round(units * 100) / 100,
          description: `${merchant} #${100 + Math.floor(rand() * 900)}`,
          category: s.category,
        });
      }
  }
  return out;
}
