import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import {
  createReminderSync,
  isReminder,
  type ReminderPort,
} from '../features/bills/lib/reminders';

const CHANNEL = 'bills';

// Shown while the app is open, too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

const port: ReminderPort = {
  scheduled: async () =>
    (await Notifications.getAllScheduledNotificationsAsync()).map(
      (n) => n.identifier,
    ),
  cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
  schedule: async ({ id, at, title, body }) => {
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: { title, body },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: at,
        channelId: CHANNEL,
      },
    });
  },
};

/** Local notifications only: nothing is registered with, or sent through, a push service. */
export const syncReminders = createReminderSync(port);

export const mayNotify = async (): Promise<boolean> =>
  (await Notifications.getPermissionsAsync()).granted;

/** Asks, if the phone still lets the app ask. `channel` is what Android's settings call them. */
export async function askToNotify(channel: string): Promise<boolean> {
  // Android only asks once a channel exists.
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: channel,
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** True once for each reminder that was tapped, also when that started the app. */
export function useReminderTapped(): boolean {
  const response = Notifications.useLastNotificationResponse();
  return Boolean(
    response && isReminder(response.notification.request.identifier),
  );
}
export const forgetTap = () => Notifications.clearLastNotificationResponse();
