import { type Locale } from '@hl/i18n';
import { directionChange } from './locale';

export interface SwitchDeps {
  /** `I18nManager.isRTL` of the running session. */
  isRTL: boolean;
  /** Persists the choice (and, signed in, saves it to the profile). */
  save(locale: Locale): Promise<void>;
  /** Re-renders in the new language (only used when the direction stays the same). */
  apply(locale: Locale): void;
  /** Asks before restarting; `false` = the user declined. */
  confirmRestart(): Promise<boolean>;
  /** Remembers that a restart for this direction was attempted (see `reconcileDirection`). */
  markRestart(direction: 'rtl' | 'ltr'): Promise<void>;
  /** `I18nManager.allowRTL(true)` + `forceRTL(rtl)`: takes effect on the next launch. */
  forceDirection(rtl: boolean): void;
  /** `Updates.reloadAsync()`. */
  restart(): Promise<void>;
}

export type SwitchResult = 'applied' | 'restarting' | 'cancelled';

/**
 * Changing language. React Native only changes the layout direction at launch, so a switch that
 * flips it (en <-> he) saves the choice, forces the new direction and restarts the app, after the
 * user confirmed; otherwise the new language applies at once.
 */
export async function switchLocale(
  next: Locale,
  deps: SwitchDeps,
): Promise<SwitchResult> {
  const change = directionChange(next, deps.isRTL);
  if (change === null) {
    await deps.save(next);
    deps.apply(next);
    return 'applied';
  }
  if (!(await deps.confirmRestart())) return 'cancelled';
  await deps.save(next);
  await deps.markRestart(change);
  deps.forceDirection(change === 'rtl');
  await deps.restart();
  return 'restarting';
}

export interface ReconcileDeps {
  isRTL: boolean;
  /** The direction a restart was last attempted for, until the layout matched again. */
  getRestart(): Promise<'rtl' | 'ltr' | null>;
  setRestart(direction: 'rtl' | 'ltr' | null): Promise<void>;
  forceDirection(rtl: boolean): void;
  restart(): Promise<void>;
}

/**
 * Launch-time check that the layout direction matches the language. One restart per direction: a
 * reload that cannot re-initialise the native layout (Expo Go, development clients) would otherwise
 * find the same mismatch again and reload forever. The direction then applies on the next cold start.
 */
export async function reconcileDirection(
  locale: Locale,
  deps: ReconcileDeps,
): Promise<'ready' | 'restarting'> {
  const change = directionChange(locale, deps.isRTL);
  const attempted = await deps.getRestart();
  if (change === null) {
    if (attempted) await deps.setRestart(null);
    return 'ready';
  }
  if (attempted === change) return 'ready';
  await deps.setRestart(change);
  deps.forceDirection(change === 'rtl');
  await deps.restart();
  return 'restarting';
}
