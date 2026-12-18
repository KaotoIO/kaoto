import { createContext, FunctionComponent, PropsWithChildren, useEffect, useState } from 'react';

import { SettingsAdapter } from '../models/settings/settings-adapter';
import { createSettingsStore, SettingsStoreApi } from '../store/settings/settings-store';

export const SettingsContext = createContext<SettingsStoreApi | undefined>(undefined);

interface SettingsProviderProps {
  /** Where the settings are kept; another adapter gets a store of its own */
  adapter: SettingsAdapter;
}

/** Provides the settings store and loads the saved settings once it is mounted */
export const SettingsProvider: FunctionComponent<PropsWithChildren<SettingsProviderProps>> = ({
  adapter,
  children,
}) => {
  const [current, setCurrent] = useState(() => ({ adapter, store: createSettingsStore(adapter) }));
  let { store } = current;
  if (current.adapter !== adapter) {
    // Adjust state while rendering (https://react.dev/learn/you-might-not-need-an-effect)
    store = createSettingsStore(adapter);
    setCurrent({ adapter, store });
  }

  useEffect(
    function loadSettings() {
      // StrictMode runs this twice on mount; the second load supersedes the first
      void store.getState().load();
    },
    [store],
  );

  return <SettingsContext.Provider value={store}>{children}</SettingsContext.Provider>;
};
