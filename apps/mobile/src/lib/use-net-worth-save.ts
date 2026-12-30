import { useApolloClient } from '@apollo/client/react';
import { useState } from 'react';
import { onNetWorthChanged } from './live/handlers';

/** Runs a save from a net worth or goal form: refreshes and closes, or keeps the error to show. */
export function useNetWorthSave(onClose: () => void) {
  const client = useApolloClient();
  const [state, setState] = useState<{ busy: boolean; error?: unknown }>({
    busy: false,
  });
  const save = (work: Promise<unknown>) => {
    setState({ busy: true });
    void work.then(
      () => {
        onNetWorthChanged(client);
        onClose();
      },
      (error: unknown) => setState({ busy: false, error }),
    );
  };
  return { ...state, save };
}
