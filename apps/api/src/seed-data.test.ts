import { describe, expect, it } from 'vitest';
import { SYSTEM_CATEGORIES } from '@hl/ledger';
import { MoneyScalar } from '@hl/money/server';
import { generateTransactions, mulberry32, SEED_MONTHS } from './seed-data.js';

describe('seed data', () => {
  it('is deterministic for a seed and different for another', () => {
    expect(generateTransactions(1)).toEqual(generateTransactions(1));
    expect(generateTransactions(1)).not.toEqual(generateTransactions(2));
    const a = mulberry32(7);
    const b = mulberry32(7);
    expect([a(), a()]).toEqual([b(), b()]);
  });

  it('covers 12 months with valid dates, 2-decimal amounts and known categories', () => {
    const txs = generateTransactions();
    const months = new Set(txs.map((t) => t.date.slice(0, 7)));
    expect(months.size).toBe(SEED_MONTHS);
    expect([...months].sort()[0]).toBe('2026-01');
    expect([...months].sort().at(-1)).toBe('2026-12');
    const keys = new Set(SYSTEM_CATEGORIES.map((c) => c.systemKey));
    for (const t of txs) {
      expect(new Date(t.date).toISOString().slice(0, 10)).toBe(t.date);
      expect(MoneyScalar.parseValue(t.amount)).toBe(t.amount);
      expect(keys.has(t.category)).toBe(true);
    }
    expect(txs.some((t) => t.amount > 0)).toBe(true);
    expect(txs.some((t) => t.amount < 0)).toBe(true);
  });

  it('has English and Hebrew merchant names', () => {
    const descriptions = generateTransactions().map((t) => t.description);
    expect(descriptions.some((d) => /[א-ת]/.test(d))).toBe(true);
    expect(descriptions.some((d) => /^[\x20-\x7e]+$/.test(d))).toBe(true);
    expect(
      descriptions.every((d) => /Demo|Fake|Fictional|הדגמה|בדיוני/.test(d)),
    ).toBe(true);
  });
});
