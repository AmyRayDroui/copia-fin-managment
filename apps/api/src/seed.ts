// `pnpm db:seed`: THROWAWAY DEV DATA ONLY. Creates a clearly fake demo household with generated
// transactions (no real data). Idempotent: re-running adds nothing. Not run by the app or CI.
import { createPrismaClient } from '@hl/db';
import { SYSTEM_CATEGORIES } from '@hl/ledger';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  DEMO_ACCOUNTS,
  DEMO_CLERK_USER_ID,
  generateTransactions,
  type DemoAccountKey,
} from './seed-data.js';

if (existsSync('../../.env')) process.loadEnvFile('../../.env');
if (process.env['NODE_ENV'] === 'production')
  throw new Error('Refusing to seed demo data in production');
const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL is not set');

// Optional: seed into an existing user's household (e.g. your own dev sign-in) instead of the fake demo user.
const clerkUserId = process.env['SEED_CLERK_USER_ID'] ?? DEMO_CLERK_USER_ID;

const db = createPrismaClient(url);
try {
  const user =
    (await db.user.findUnique({
      where: { clerkUserId },
      select: { id: true, memberships: { select: { householdId: true } } },
    })) ??
    (await db.user.create({
      data: {
        clerkUserId,
        memberships: { create: { role: 'owner', household: { create: {} } } },
      },
      select: { id: true, memberships: { select: { householdId: true } } },
    }));
  const householdId = user.memberships[0]!.householdId;

  await db.category.createMany({
    data: SYSTEM_CATEGORIES.map((c) => ({ ...c, householdId })),
    skipDuplicates: true,
  });
  const categories = new Map(
    (await db.category.findMany({ where: { householdId } })).map((c) => [
      c.systemKey,
      c.id,
    ]),
  );

  const accountIds = {} as Record<DemoAccountKey, string>;
  for (const a of DEMO_ACCOUNTS) {
    const existing = await db.account.findFirst({
      where: { householdId, name: a.name },
    });
    accountIds[a.key] = (
      existing ??
      (await db.account.create({
        data: { householdId, name: a.name, type: a.type, currency: 'ILS' },
      }))
    ).id;
  }

  // dedupeKey as in SPEC §6: sha1(accountId | date | amount | description | occurrenceIndex)
  const seen = new Map<string, number>();
  const rows = generateTransactions().map((t) => {
    const accountId = accountIds[t.account];
    const base = `${accountId}|${t.date}|${t.amount.toFixed(2)}|${t.description}`;
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return {
      householdId,
      accountId,
      date: new Date(t.date),
      amount: t.amount.toFixed(2),
      currency: 'ILS',
      description: t.description,
      merchant: t.description.replace(/ #\d+$/, ''),
      categoryId: categories.get(t.category)!,
      dedupeKey: createHash('sha1')
        .update(`${base}|${occurrence}`)
        .digest('hex'),
    };
  });
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 500)
    inserted += (
      await db.transaction.createMany({
        data: rows.slice(i, i + 500),
        skipDuplicates: true,
      })
    ).count;

  console.log(
    `Seeded FAKE demo household ${householdId}: ${inserted} new of ${rows.length} transactions.`,
  );
  console.log(
    `Sign in as it with the dev fake auth provider, sub = ${clerkUserId}`,
  );
} finally {
  await db.$disconnect();
}
