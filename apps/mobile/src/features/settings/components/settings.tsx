import { useMutation } from '@apollo/client/react';
import { isLocale, type Locale } from '@hl/i18n';
import { UpdateLocaleDocument } from '@hl/identity/client';
import { ScrollView, StyleSheet, View } from 'react-native';
import { API_URL } from '../../../config';
import { AppText, Button, Card, Segmented } from '../../../components/ui';
import { DemoRoot } from '../../../demo/enabled';
import { schemes, type SchemePref } from '../../../lib/theme/scheme';
import { useApp } from '../../../providers/app';
import { useSession } from '../../../providers/session';
import { RemindersCard } from '../../bills/components/reminders-card';
import { DeleteHousehold } from './delete-household';
import { HouseholdCard } from './household-card';

/** Settings: language (en/he; a direction change restarts the app), theme, sign out. */
export function Settings() {
  const { t, locale, schemePref, setLocale, setSchemePref, colors } = useApp();
  const { signOut, canSignOut = true } = useSession();
  const [updateLocale] = useMutation(UpdateLocaleDocument);

  const chooseLocale = (next: string) => {
    if (!isLocale(next) || next === locale) return;
    // The profile keeps the language too; a failure (offline) must not block switching.
    void setLocale(next as Locale, () =>
      updateLocale({ variables: { locale: next } }).then(
        () => undefined,
        () => undefined,
      ),
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <HouseholdCard />
      <Card style={styles.card}>
        <AppText weight="extrabold" size={18}>
          {t('common.settings.language')}
        </AppText>
        <Segmented
          label={t('common.settings.language')}
          value={locale}
          options={[
            { value: 'en', label: t('mobile.settings.english') },
            { value: 'he', label: t('mobile.settings.hebrew') },
          ]}
          onChange={chooseLocale}
        />
        <AppText size={13} color={colors.muted}>
          {t('common.settings.languageHint')}
        </AppText>
      </Card>
      <Card style={styles.card}>
        <AppText weight="extrabold" size={18}>
          {t('mobile.settings.theme')}
        </AppText>
        <Segmented<SchemePref>
          label={t('mobile.settings.theme')}
          value={schemePref}
          options={schemes.map((s) => ({
            value: s,
            label: t(`common.theme.${s}`),
          }))}
          onChange={setSchemePref}
        />
      </Card>
      <RemindersCard />
      <DeleteHousehold />
      {canSignOut ? (
        <Button
          variant="outline"
          label={t('mobile.settings.signOut')}
          onPress={() => void signOut()}
        />
      ) : null}
      {__DEV__ ? (
        <View style={styles.dev}>
          <AppText size={12} color={colors.muted}>
            {DemoRoot
              ? t('mobile.demo.banner')
              : t('mobile.settings.apiUrl', { url: API_URL })}
          </AppText>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  card: { gap: 12 },
  dev: { alignItems: 'center' },
});
