import type { Locale } from '@hl/i18n';
import { getLocales } from 'expo-localization';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';
import { createI18n, translator, type Translate } from '../lib/i18n/create';
import { resolveLocale } from '../lib/i18n/locale';
import {
  reconcileDirection,
  switchLocale,
  type SwitchResult,
} from '../lib/i18n/switch';
import {
  loadPrefs,
  loadRestart,
  saveLocale,
  saveReminderDays,
  saveRestart,
  saveScheme,
} from '../lib/prefs';
import {
  resolveScheme,
  type Scheme,
  type SchemePref,
} from '../lib/theme/scheme';
import { colors, type Colors } from '../lib/theme/tokens';
import {
  confirmRestart,
  forceDirection,
  isRTL,
  restart,
} from '../platform/direction';
import { store } from '../platform/storage';

interface AppValue {
  locale: Locale;
  t: Translate;
  colors: Colors;
  scheme: Scheme;
  schemePref: SchemePref;
  setSchemePref(pref: SchemePref): void;
  /** Days before a bill's due date this phone reminds of it; null = never. */
  reminderDays: number | null;
  setReminderDays(days: number | null): void;
  /** `sync` runs before a restart too (e.g. saving the language to the profile). */
  setLocale(next: Locale, sync?: () => Promise<void>): Promise<SwitchResult>;
}

const AppContext = createContext<AppValue | undefined>(undefined);

export function useApp(): AppValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp outside AppProvider');
  return value;
}
export const useT = () => useApp().t;
export const useTheme = () => useApp().colors;

/**
 * Loads the stored language/theme, resolves them against the device settings, makes the layout
 * direction match the language (one restart the first time a Hebrew device launches), and provides
 * translations + theme to the tree. Renders nothing until that is settled (the splash screen shows).
 */
export function AppProvider({ children }: { children: ReactNode }) {
  const [initial, setInitial] = useState<{
    locale: Locale;
    scheme: SchemePref;
    reminderDays: number | null;
  }>();
  useEffect(() => {
    void loadPrefs(store).then(async (prefs) => {
      const locale = resolveLocale(
        prefs.locale,
        getLocales().map((l) => l.languageTag),
      );
      const state = await reconcileDirection(locale, {
        isRTL: isRTL(),
        getRestart: () => loadRestart(store),
        setRestart: (d) => saveRestart(store, d),
        forceDirection,
        restart,
      });
      if (state === 'ready')
        setInitial({
          locale,
          scheme: prefs.scheme,
          reminderDays: prefs.reminderDays,
        });
    });
  }, []);
  return initial ? (
    <Ready
      locale={initial.locale}
      scheme={initial.scheme}
      reminderDays={initial.reminderDays}
    >
      {children}
    </Ready>
  ) : null;
}

function Ready({
  locale: initialLocale,
  scheme: initialScheme,
  reminderDays: initialReminderDays,
  children,
}: {
  locale: Locale;
  scheme: SchemePref;
  reminderDays: number | null;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState(initialLocale);
  const [schemePref, setSchemePrefState] = useState(initialScheme);
  const [reminderDays, setReminderDaysState] = useState(initialReminderDays);
  const system = useColorScheme();
  const i18n = useMemo(() => createI18n(initialLocale), [initialLocale]);
  const t = useMemo(() => {
    void i18n.changeLanguage(locale);
    return translator(i18n);
  }, [i18n, locale]);

  const setLocale = useCallback<AppValue['setLocale']>(
    (next, sync) =>
      switchLocale(next, {
        isRTL: isRTL(),
        save: async (l) => {
          await saveLocale(store, l);
          await sync?.();
        },
        apply: setLocaleState,
        confirmRestart: () => confirmRestart(t),
        markRestart: (d) => saveRestart(store, d),
        forceDirection,
        restart,
      }),
    [t],
  );
  const setSchemePref = useCallback((pref: SchemePref) => {
    setSchemePrefState(pref);
    void saveScheme(store, pref);
  }, []);

  const setReminderDays = useCallback((days: number | null) => {
    setReminderDaysState(days);
    void saveReminderDays(store, days);
  }, []);

  const scheme = resolveScheme(schemePref, system);
  const value = useMemo<AppValue>(
    () => ({
      locale,
      t,
      colors: colors[scheme],
      scheme,
      schemePref,
      setSchemePref,
      reminderDays,
      setReminderDays,
      setLocale,
    }),
    [
      locale,
      t,
      scheme,
      schemePref,
      setSchemePref,
      reminderDays,
      setReminderDays,
      setLocale,
    ],
  );
  return <AppContext value={value}>{children}</AppContext>;
}
