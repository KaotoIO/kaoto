import { useContext } from 'react';
import { useStore } from 'zustand';

import { SettingsContext } from '../providers/settings.provider';
import { SettingsState } from '../store/settings/settings-state';
import { SettingsStoreApi } from '../store/settings/settings-store';

export const errorMessage = '`useSettingsStore()` should be called into `SettingsProvider`';

/** The settings store, for calling its actions in handlers or subscribing to it. Throws outside a `SettingsProvider`. */
export function useSettingsStoreApi(): SettingsStoreApi {
  const store = useContext(SettingsContext);
  if (!store) throw new Error(errorMessage);
  return store;
}

/**
 * Selects from the settings store; the component renders again when the selected value changes.
 * Wrap a selector that builds a new array or object in `useShallow`.
 */
export function useSettingsStore<T>(selector: (state: SettingsState) => T): T {
  return useStore(useSettingsStoreApi(), selector);
}
