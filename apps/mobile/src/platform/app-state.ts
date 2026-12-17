import { AppState } from 'react-native';
import type { AppStateSource } from '../lib/live/controller';

/** React Native's `AppState` as the live controller's source. */
export const appState: AppStateSource = {
  get current() {
    return AppState.currentState ?? 'unknown';
  },
  listen(onChange) {
    const subscription = AppState.addEventListener('change', onChange);
    return () => subscription.remove();
  },
};
