import * as Updates from 'expo-updates';
import { Alert, DevSettings, I18nManager } from 'react-native';
import type { Translate } from '../lib/i18n/create';

export const isRTL = () => I18nManager.isRTL;

/** Takes effect on the next launch. */
export function forceDirection(rtl: boolean): void {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(rtl);
}

/** `Updates.reloadAsync()`; development clients cannot, so they fall back to a JS reload. */
export async function restart(): Promise<void> {
  try {
    await Updates.reloadAsync();
  } catch {
    DevSettings.reload();
  }
}

/** The "restart to switch the layout direction" prompt. */
export const confirmRestart = (t: Translate) =>
  new Promise<boolean>((resolve) => {
    Alert.alert(
      t('mobile.settings.restartTitle'),
      t('mobile.settings.restartBody'),
      [
        {
          text: t('common.action.cancel'),
          style: 'cancel',
          onPress: () => resolve(false),
        },
        {
          text: t('mobile.settings.restartConfirm'),
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
