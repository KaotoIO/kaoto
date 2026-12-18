import { createStore } from 'zustand/vanilla';

import { mergeSettings, withDefaultSettings } from '../../models/settings/settings.model';
import { SettingsAdapter } from '../../models/settings/settings-adapter';
import { SettingsState } from './settings-state';

export type SettingsStoreApi = ReturnType<typeof createSettingsStore>;

const assertIsReady = (status: SettingsState['status']): void => {
  if (status !== 'ready') throw new Error('The settings cannot be changed before they are loaded');
};

const toError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/**
 * Creates the store of the settings over an adapter.
 *
 * Every change goes to the adapter first and reaches the state once the adapter confirmed it; when the adapter
 * refuses, the state stays and the promise rejects with an `Error`. Updates run one after another, each merged against
 * the settings the one before produced. Nothing loads until `load()` is called, and nothing can be changed before it
 * ends, so the defaults never overwrite saved settings. A load waits for the updates still running, so it never
 * reads while one is writing, and an update that was queued when a load began is rejected, as it would be before
 * the first load.
 *
 * To react to a change of the settings, subscribe with `store.subscribe` and compare `settingsVersion`.
 */
export const createSettingsStore = (adapter: SettingsAdapter) => {
  /** Counts the loads, so that an older load that ends late does not overwrite a newer one */
  let loads = 0;
  /** The last update, settled either way, so that the next one waits for it */
  let lastUpdate: Promise<unknown> = Promise.resolve();

  return createStore<SettingsState>()((set, get) => ({
    settings: withDefaultSettings(),
    settingsVersion: 0,
    status: 'loading',
    error: undefined,

    async load() {
      const load = ++loads;
      set({ status: 'loading', error: undefined });
      try {
        await lastUpdate;
        const settings = await adapter.getSettings();
        if (load !== loads) return;
        set((state) => ({ settings, settingsVersion: state.settingsVersion + 1, status: 'ready' }));
      } catch (error) {
        if (load !== loads) return;
        set({ status: 'error', error: toError(error) });
      }
    },

    async update(patch) {
      assertIsReady(get().status);

      const saved = lastUpdate.then(async () => {
        assertIsReady(get().status);
        const settings = mergeSettings(get().settings, patch);
        await adapter.saveSettings(settings);
        set((state) => ({ settings, settingsVersion: state.settingsVersion + 1 }));
      });
      lastUpdate = saved.catch(() => undefined);

      try {
        await saved;
      } catch (error) {
        throw toError(error);
      }
    },
  }));
};
