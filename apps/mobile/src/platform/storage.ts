import AsyncStorage from '@react-native-async-storage/async-storage';
import type { KeyValueStore } from '../lib/prefs';

/** Device-local preferences (language, theme). */
export const store: KeyValueStore = AsyncStorage;
