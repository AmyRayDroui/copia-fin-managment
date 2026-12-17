import { useApolloClient } from '@apollo/client/react';
import { useEffect } from 'react';
import { createLiveController } from '../lib/live/controller';
import { onResume } from '../lib/live/handlers';
import { startSubscriptions } from '../lib/live/subscribe';
import { appState } from '../platform/app-state';

/**
 * Mounted once while signed in: the realtime subscriptions run only while the app is in the
 * foreground (connect on `active`, dispose on `background`), and what was missed while it was away
 * is refetched when it comes back (lib/live/controller.ts).
 */
export function LiveUpdates() {
  const client = useApolloClient();
  useEffect(
    () =>
      createLiveController({
        appState,
        start: () => startSubscriptions(client),
        onResume: () => onResume(client),
      }).attach(),
    [client],
  );
  return null;
}
