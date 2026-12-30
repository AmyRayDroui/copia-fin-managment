import { describe, expect, it } from 'vitest';
import {
  currentMonth,
  formatAmount,
  formatCompact,
  formatDateTime,
  formatDay,
  formatMoney,
  formatPercent,
  intlTag,
  monthLabel,
  monthYear,
  recentMonths,
  today,
} from './format';

describe('formatMoney', () => {
  it('formats whole ILS per locale', () => {
    expect(formatMoney(1234.5, 'en')).toMatch(/₪\s?1,235/);
    expect(formatMoney(-1234, 'he')).toMatch(/1,234/);
    expect(formatMoney(-1234, 'he')).toContain('₪');
  });

  it('honours another currency', () => {
    expect(formatMoney(10, 'en', 'USD')).toMatch(/US\$|\$/);
  });
});

describe('formatPercent / intlTag', () => {
  it('rounds to whole percent', () => {
    expect(formatPercent(0.376, 'en')).toBe('38%');
    expect(intlTag('he')).toBe('he-IL');
    expect(intlTag('en')).toBe('en-IL');
  });
});

describe('month helpers', () => {
  it('labels months in UTC, never shifting at timezone edges', () => {
    expect(monthLabel('2026-12', 'en')).toBe('Dec');
    expect(monthLabel('2026-12', 'en', 'long')).toBe('December');
    expect(monthLabel('2026-01', 'he', 'long')).toBe('ינואר');
    expect(monthYear('2026-12', 'en')).toBe('2026');
  });

  it('computes the current and the last N months', () => {
    const now = new Date(2026, 11, 16);
    expect(currentMonth(now)).toBe('2026-12');
    expect(recentMonths(now, 3)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(recentMonths(new Date(2026, 1, 1), 4)).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });
});

describe('ledger formats', () => {
  it('formatCompact is short enough for an axis', () => {
    expect(formatCompact(1_250_000, 'en')).toBe('₪1.25M');
    expect(formatCompact(0, 'en')).toBe('₪0');
  });

  it('formatAmount keeps the cents and the sign', () => {
    expect(formatAmount(-12.5, 'en')).toMatch(/12\.50/);
    expect(formatAmount(-12.5, 'en')).toMatch(/-/);
    expect(formatAmount(1234.5, 'he')).toMatch(/1,234\.50/);
    expect(formatAmount(3, 'en', 'USD')).toMatch(/\$/);
  });

  it('formatDay shows the stored calendar day in both locales, ignoring a time part', () => {
    expect(formatDay('2026-12-01', 'en')).toMatch(/1.*Dec.*2026/);
    expect(formatDay('2026-12-01T23:30:00.000Z', 'en')).toMatch(/1.*Dec.*2026/);
    expect(formatDay('2026-12-01', 'he')).toMatch(/2026/);
  });

  it('formatDateTime renders a timestamp', () => {
    expect(formatDateTime('2026-12-01T10:00:00.000Z', 'en')).toMatch(/2026/);
  });
});

describe('today', () => {
  it('is the calendar day on the device, not in UTC', () => {
    expect(today(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05');
    expect(today(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
  });
});
