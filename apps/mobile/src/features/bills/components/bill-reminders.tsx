import { useQuery } from '@apollo/client/react';
import { billsRange } from '@hl/bills';
import { BillOccurrencesDocument } from '@hl/bills/client';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { today } from '../../../lib/format';
import { appState } from '../../../platform/app-state';
import {
  forgetTap,
  syncReminders,
  useReminderTapped,
} from '../../../platform/notifications';
import { useApp } from '../../../providers/app';
import { planReminders } from '../lib/reminders';

/**
 * Mounted once while signed in: keeps the phone's reminders in step with the bills whenever they
 * change here, and opens the bills when a reminder is tapped.
 */
export function BillReminders() {
  const { t, reminderDays } = useApp();
  const router = useRouter();
  const [day, setDay] = useState(() => today(new Date()));
  // The app can stay in memory for weeks; the bills ahead must not stop at an old date.
  useEffect(() => appState.listen(() => setDay(today(new Date()))), []);

  const { data } = useQuery(BillOccurrencesDocument, {
    variables: billsRange(day),
    skip: reminderDays === null,
  });
  const occurrences = data?.billOccurrences;
  useEffect(() => {
    if (reminderDays === null) void syncReminders([]);
    // While it loads, or offline: what is scheduled is still the best we know.
    else if (occurrences)
      void syncReminders(
        planReminders(occurrences, reminderDays, new Date(), t),
      );
  }, [occurrences, reminderDays, t]);

  const tapped = useReminderTapped();
  useEffect(() => {
    if (!tapped) return;
    forgetTap();
    router.navigate('/bills');
  }, [tapped, router]);
  return null;
}
