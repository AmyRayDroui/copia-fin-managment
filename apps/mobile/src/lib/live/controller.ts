/** The slice of React Native's `AppState` the controller needs (no RN import: unit-testable). */
export interface AppStateSource {
  readonly current: string;
  /** Subscribes to changes; returns the unsubscribe function. */
  listen(onChange: (state: string) => void): () => void;
}

export interface LiveOptions {
  appState: AppStateSource;
  /** Opens the subscriptions; returns what closes them (and so the socket). */
  start(): () => void;
  /** The app came back to the foreground after a stop: what was published meanwhile was missed. */
  onResume(): void;
  /** `true` while the subscriptions are open (drives the "live" indicator). */
  onChange?(live: boolean): void;
}

/**
 * Subscriptions run only while the app is foregrounded (SPEC §9): started when `AppState` is
 * `active`, disposed on `background`. `inactive` (iOS: a pulled-down notification, the app switcher)
 * is transient and changes nothing.
 */
export function createLiveController(options: LiveOptions) {
  let stop: (() => void) | undefined;
  let ranBefore = false;

  const run = () => {
    if (stop) return;
    stop = options.start();
    if (ranBefore) options.onResume();
    ranBefore = true;
    options.onChange?.(true);
  };
  const halt = () => {
    if (!stop) return;
    stop();
    stop = undefined;
    options.onChange?.(false);
  };
  const apply = (state: string) => {
    if (state === 'active') run();
    else if (state === 'background') halt();
  };

  return {
    /** Starts following `AppState`; returns the detach function (also stops the subscriptions). */
    attach() {
      apply(options.appState.current);
      const off = options.appState.listen(apply);
      return () => {
        off();
        halt();
      };
    },
  };
}
