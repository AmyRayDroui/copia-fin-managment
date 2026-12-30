import { useEffect, useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { Chips } from '../../../components/form';
import { AppText, Button, Card } from '../../../components/ui';
import { askToNotify, mayNotify } from '../../../platform/notifications';
import { useApp } from '../../../providers/app';
import { REMINDER_CHOICES } from '../lib/reminders';

const OFF = 'off';

/** When this phone reminds of a bill. Off until someone chooses, and only then does it ask. */
export function RemindersCard() {
  const { t, colors, reminderDays, setReminderDays } = useApp();
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    // Switched off in the phone's settings since.
    if (reminderDays !== null)
      void mayNotify().then((allowed) => setDenied(!allowed));
  }, [reminderDays]);

  const choose = async (id: string) => {
    if (id === OFF) {
      setDenied(false);
      setReminderDays(null);
      return;
    }
    const allowed = await askToNotify(t('bills.page.title'));
    setDenied(!allowed);
    if (allowed) setReminderDays(Number(id));
  };

  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={18}>
        {t('mobile.reminders.title')}
      </AppText>
      <Chips
        label={t('mobile.reminders.hint')}
        value={reminderDays === null ? OFF : String(reminderDays)}
        options={[
          { id: OFF, label: t('mobile.reminders.off') },
          ...REMINDER_CHOICES.map((days) => ({
            id: String(days),
            label: t('mobile.reminders.before', { days }),
          })),
        ]}
        onChange={(id) => void choose(id)}
      />
      {denied ? (
        <>
          <AppText accessibilityRole="alert" weight="bold" color={colors.exp}>
            {t('mobile.reminders.denied')}
          </AppText>
          <Button
            variant="outline"
            label={t('mobile.reminders.openSettings')}
            onPress={() => void Linking.openSettings()}
          />
        </>
      ) : null}
      <AppText size={13} color={colors.muted}>
        {t('mobile.reminders.sync')}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: 12 } });
