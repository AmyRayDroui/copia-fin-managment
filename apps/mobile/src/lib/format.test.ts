import { describe, expect, it } from 'vitest';
import {
  currentMonth,
  formatAmount,
  formatCompact,
  formatDay,
  formatMoney,
  formatPercent,
  intlTag,
  monthLabel,
  monthYear,
  recentMonths,
  today,
} from './format';

describe('format', () => {
  it('uses Israeli conventions for both languages', () => {
    expect(intlTag('he')).toBe('he-IL');
    expect(intlTag('en')).toBe('en-IL');
  });

  it('shows whole currency units on the dashboard and cents on ledger rows', () => {
    expect(formatMoney(1234.56, 'en')).toMatch(/1,235/);
    expect(formatMoney(1234.56, 'en')).not.toMatch(/\.56/);
    expect(formatAmount(-1234.5, 'en')).toMatch(/1,234\.50/);
    expect(formatAmount(-1234.5, 'en')).toMatch(/-/);
    expect(formatMoney(18400, 'he')).toMatch(/18,400/);
  });

  it('shortens an amount for an axis', () => {
    expect(
      [1_250_000, -900_000, 1500, 250, 0].map((v) => formatCompact(v, 'en')),
    ).toEqual(['1.25M', '-900K', '1.5K', '250', '0']);
  });

  it('formats a fraction as a percentage', () => {
    expect(formatPercent(0.37, 'en')).toBe('37%');
  });

  it('labels months and days as stored, whatever the device timezone', () => {
    expect(monthLabel('2026-12', 'en')).toBe('Dec');
    expect(monthLabel('2026-12', 'en', 'long')).toBe('December');
    expect(monthYear('2026-12', 'en')).toBe('2026');
    expect(formatDay('2026-12-16', 'en')).toMatch(/16.*Dec.*2026/);
    expect(formatDay('2026-12-16T23:30:00Z', 'en')).toMatch(/16.*Dec.*2026/);
    expect(monthLabel('2026-12', 'he')).toMatch(/דצמ/);
  });

  it('computes the current and recent months in the user timezone', () => {
    const now = new Date(2026, 0, 31, 12);
    expect(currentMonth(now)).toBe('2026-01');
    expect(recentMonths(now, 3)).toEqual(['2025-11', '2025-12', '2026-01']);
    expect(recentMonths(now, 12)).toHaveLength(12);
  });
});

describe('today', () => {
  it('is the calendar day on the device, not in UTC', () => {
    expect(today(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05');
    expect(today(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
  });
});
