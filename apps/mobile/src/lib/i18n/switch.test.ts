import { describe, expect, it, vi } from 'vitest';
import {
  reconcileDirection,
  switchLocale,
  type ReconcileDeps,
  type SwitchDeps,
} from './switch';

function deps(overrides: Partial<SwitchDeps> = {}) {
  const calls: string[] = [];
  const d: SwitchDeps = {
    isRTL: false,
    save: vi.fn(async (l) => void calls.push(`save:${l}`)),
    apply: vi.fn((l) => void calls.push(`apply:${l}`)),
    confirmRestart: vi.fn(async () => true),
    markRestart: vi.fn(async (d) => void calls.push(`mark:${d}`)),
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
    expect(calls).toEqual(['save:he', 'mark:rtl', 'force:true', 'restart']);
    expect(d.apply).not.toHaveBeenCalled();
  });

  it('he -> en forces LTR', async () => {
    const { d, calls } = deps({ isRTL: true });
    await switchLocale('en', d);
    expect(calls).toEqual(['save:en', 'mark:ltr', 'force:false', 'restart']);
  });

  it('does nothing when the user declines the restart', async () => {
    const { d, calls } = deps({ confirmRestart: async () => false });
    expect(await switchLocale('he', d)).toBe('cancelled');
    expect(calls).toEqual([]);
  });
});

describe('reconcileDirection', () => {
  function rd(over: Partial<ReconcileDeps> = {}) {
    const calls: string[] = [];
    const d: ReconcileDeps = {
      isRTL: false,
      getRestart: async () => null,
      setRestart: vi.fn(async (v) => void calls.push(`set:${v}`)),
      forceDirection: vi.fn((rtl) => void calls.push(`force:${rtl}`)),
      restart: vi.fn(async () => void calls.push('restart')),
      ...over,
    };
    return { d, calls };
  }

  it('is ready when the direction already matches', async () => {
    const { d, calls } = rd();
    expect(await reconcileDirection('en', d)).toBe('ready');
    expect(calls).toEqual([]);
  });

  it('forces the direction and restarts once on a mismatch', async () => {
    const { d, calls } = rd();
    expect(await reconcileDirection('he', d)).toBe('restarting');
    expect(calls).toEqual(['set:rtl', 'force:true', 'restart']);
  });

  it('does not restart again when that restart changed nothing (no reload loop)', async () => {
    const { d, calls } = rd({ getRestart: async () => 'rtl' });
    expect(await reconcileDirection('he', d)).toBe('ready');
    expect(calls).toEqual([]);
  });

  it('tries again for a different direction', async () => {
    const { d, calls } = rd({ isRTL: true, getRestart: async () => 'rtl' });
    expect(await reconcileDirection('en', d)).toBe('restarting');
    expect(calls).toEqual(['set:ltr', 'force:false', 'restart']);
  });

  it('clears the marker once the layout matches', async () => {
    const { d, calls } = rd({ isRTL: true, getRestart: async () => 'rtl' });
    expect(await reconcileDirection('he', d)).toBe('ready');
    expect(calls).toEqual(['set:null']);
  });
});
