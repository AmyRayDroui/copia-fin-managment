import { describe, expect, it, vi } from 'vitest';
import { switchLocale, type SwitchDeps } from './switch';

function deps(overrides: Partial<SwitchDeps> = {}) {
  const calls: string[] = [];
  const d: SwitchDeps = {
    isRTL: false,
    save: vi.fn(async (l) => void calls.push(`save:${l}`)),
    apply: vi.fn((l) => void calls.push(`apply:${l}`)),
    confirmRestart: vi.fn(async () => true),
    forceDirection: vi.fn((rtl) => void calls.push(`force:${rtl}`)),
    restart: vi.fn(async () => void calls.push('restart')),
    ...overrides,
  };
  return { d, calls };
}

describe('switchLocale', () => {
  it('applies a same-direction language at once, without a restart', async () => {
    const { d, calls } = deps({ isRTL: true });
    expect(await switchLocale('he', d)).toBe('applied');
    expect(calls).toEqual(['save:he', 'apply:he']);
    expect(d.confirmRestart).not.toHaveBeenCalled();
  });

  it('en -> he: confirms, saves, forces RTL, then restarts (in that order)', async () => {
    const { d, calls } = deps();
    expect(await switchLocale('he', d)).toBe('restarting');
    expect(calls).toEqual(['save:he', 'force:true', 'restart']);
    expect(d.apply).not.toHaveBeenCalled();
  });

  it('he -> en forces LTR', async () => {
    const { d, calls } = deps({ isRTL: true });
    await switchLocale('en', d);
    expect(calls).toEqual(['save:en', 'force:false', 'restart']);
  });

  it('does nothing when the user declines the restart', async () => {
    const { d, calls } = deps({ confirmRestart: async () => false });
    expect(await switchLocale('he', d)).toBe('cancelled');
    expect(calls).toEqual([]);
  });
});
