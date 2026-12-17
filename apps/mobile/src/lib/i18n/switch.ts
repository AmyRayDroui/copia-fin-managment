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
  deps.forceDirection(change === 'rtl');
  await deps.restart();
  return 'restarting';
}
