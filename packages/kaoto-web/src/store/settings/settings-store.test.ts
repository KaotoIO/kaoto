import { ColorScheme } from '@kaoto/kaoto/models';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_SETTINGS, WebSettingsModel, withDefaultSettings } from '../../models/settings/settings.model';
import { SettingsAdapter } from '../../models/settings/settings-adapter';
import { InMemorySettingsAdapter } from '../../stubs/in-memory-settings-adapter';
import { createSettingsStore } from './settings-store';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const createLoadedStore = async (adapter = new InMemorySettingsAdapter()) => {
  const store = createSettingsStore(adapter);
  await store.getState().load();
  return store;
};

describe('createSettingsStore', () => {
  it('starts loading with the defaults and version 0, and reads nothing until load() is called', () => {
    const adapter = new InMemorySettingsAdapter();
    const getSettings = vi.spyOn(adapter, 'getSettings');

    const store = createSettingsStore(adapter);

    expect(store.getState()).toMatchObject({ status: 'loading', settingsVersion: 0, settings: DEFAULT_SETTINGS });
    expect(getSettings).not.toHaveBeenCalled();
  });

  describe('load', () => {
    it('becomes ready with the saved settings and raises the version', async () => {
      const store = await createLoadedStore(new InMemorySettingsAdapter({ runtimeCatalogName: 'Camel Main 4.23.0' }));

      expect(store.getState().status).toBe('ready');
      expect(store.getState().settings.runtimeCatalogName).toBe('Camel Main 4.23.0');
      expect(store.getState().settingsVersion).toBe(1);
    });

    it('reports the error when the settings cannot be read, and the version stays', async () => {
      const adapter = new InMemorySettingsAdapter();
      adapter.readError = new Error('cannot read');
      const store = await createLoadedStore(adapter);

      expect(store.getState().status).toBe('error');
      expect(store.getState().error?.message).toBe('cannot read');
      expect(store.getState().settingsVersion).toBe(0);
    });

    it('handles non-Error exceptions gracefully when settings cannot be read', async () => {
      const adapter = new InMemorySettingsAdapter();
      vi.spyOn(adapter, 'getSettings').mockRejectedValue('cannot read settings');
      const store = createSettingsStore(adapter);
      await store.getState().load();

      expect(store.getState().status).toBe('error');
      expect(store.getState().error?.message).toBe('cannot read settings');
    });

    it('works again on a retry', async () => {
      const adapter = new InMemorySettingsAdapter();
      adapter.readError = new Error('cannot read');
      const store = await createLoadedStore(adapter);

      adapter.readError = undefined;
      await store.getState().load();

      expect(store.getState()).toMatchObject({ status: 'ready', error: undefined, settingsVersion: 1 });
    });

    it('ignores a load that ends after a newer one', async () => {
      const first = deferred<WebSettingsModel>();
      const second = deferred<WebSettingsModel>();
      const adapter: SettingsAdapter = {
        getSettings: vi
          .fn<SettingsAdapter['getSettings']>()
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(second.promise),
        saveSettings: vi.fn<SettingsAdapter['saveSettings']>(),
      };
      const store = createSettingsStore(adapter);

      const firstLoad = store.getState().load();
      const secondLoad = store.getState().load();
      second.resolve(withDefaultSettings({ runtimeCatalogName: 'new' }));
      await secondLoad;
      first.resolve(withDefaultSettings({ runtimeCatalogName: 'old' }));
      await firstLoad;

      expect(store.getState().settings.runtimeCatalogName).toBe('new');
      expect(store.getState().settingsVersion).toBe(1);
    });

    it('ignores a failed older load that ends after a newer successful one', async () => {
      const first = deferred<WebSettingsModel>();
      const second = deferred<WebSettingsModel>();
      const adapter: SettingsAdapter = {
        getSettings: vi
          .fn<SettingsAdapter['getSettings']>()
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(second.promise),
        saveSettings: vi.fn<SettingsAdapter['saveSettings']>(),
      };
      const store = createSettingsStore(adapter);

      const firstLoad = store.getState().load();
      const secondLoad = store.getState().load();

      // Second load resolves successfully, status becomes 'ready'
      second.resolve(withDefaultSettings({ runtimeCatalogName: 'new' }));
      await secondLoad;
      expect(store.getState().status).toBe('ready');

      // First load rejects (fails), but since it is older, its rejection is ignored and status stays 'ready'
      first.reject(new Error('old load failed'));
      await firstLoad;

      expect(store.getState().status).toBe('ready');
      expect(store.getState().settings.runtimeCatalogName).toBe('new');
    });

    it('ignores a newer load if it is cancelled or superseded by another', async () => {
      const first = deferred<WebSettingsModel>();
      const second = deferred<WebSettingsModel>();
      const adapter: SettingsAdapter = {
        getSettings: vi
          .fn<SettingsAdapter['getSettings']>()
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(second.promise),
        saveSettings: vi.fn<SettingsAdapter['saveSettings']>(),
      };
      const store = createSettingsStore(adapter);

      const firstLoad = store.getState().load();
      const secondLoad = store.getState().load();

      // Rejects the first load, which is older and should be ignored
      first.reject(new Error('older load error'));
      await firstLoad;

      second.resolve(withDefaultSettings({ runtimeCatalogName: 'new' }));
      await secondLoad;

      expect(store.getState().status).toBe('ready');
      expect(store.getState().settings.runtimeCatalogName).toBe('new');
    });
  });

  describe('update', () => {
    it('rejects before the settings are loaded and saves nothing', async () => {
      const adapter = new InMemorySettingsAdapter();
      const saveSettings = vi.spyOn(adapter, 'saveSettings');
      const store = createSettingsStore(adapter);

      await expect(store.getState().update({ runtimeCatalogName: 'X' })).rejects.toThrow(
        'The settings cannot be changed before they are loaded',
      );

      expect(saveSettings).not.toHaveBeenCalled();
    });

    it('saves first and changes the state only when the save is done', async () => {
      const adapter = new InMemorySettingsAdapter();
      const store = await createLoadedStore(adapter);
      const saved = deferred<void>();
      vi.spyOn(adapter, 'saveSettings').mockImplementationOnce(() => saved.promise);

      const updating = store.getState().update({ runtimeCatalogName: 'X' });
      await flush();
      expect(store.getState().settings.runtimeCatalogName).toBe('');

      saved.resolve();
      await updating;

      expect(store.getState().settings.runtimeCatalogName).toBe('X');
      expect(store.getState().settingsVersion).toBe(2);
    });

    it('keeps the state and rejects with an Error when the save fails', async () => {
      const adapter = new InMemorySettingsAdapter();
      const store = await createLoadedStore(adapter);
      adapter.writeError = new Error('disk full');

      await expect(store.getState().update({ runtimeCatalogName: 'X' })).rejects.toThrow('disk full');

      expect(store.getState().settings.runtimeCatalogName).toBe('');
      expect(store.getState().settingsVersion).toBe(1);

      adapter.writeError = undefined;
      await store.getState().update({ runtimeCatalogName: 'Y' });
      expect(store.getState().settings.runtimeCatalogName).toBe('Y');
      expect(store.getState().settingsVersion).toBe(2);
    });

    it('rejects an update that was queued when a load began, and saves nothing for it', async () => {
      const adapter = new InMemorySettingsAdapter();
      const store = await createLoadedStore(adapter);
      const firstSaved = deferred<void>();
      const saveSettings = vi.spyOn(adapter, 'saveSettings').mockImplementationOnce(() => firstSaved.promise);

      const first = store.getState().update({ runtimeCatalogName: 'A' });
      await vi.waitFor(() => {
        expect(saveSettings).toHaveBeenCalledTimes(1);
      });
      const queued = store.getState().update({ testingCatalogName: 'B' });
      const queuedRejection = expect(queued).rejects.toThrow('before they are loaded');
      const loading = store.getState().load();
      firstSaved.resolve();
      await Promise.all([first, queuedRejection, loading]);

      expect(saveSettings).toHaveBeenCalledTimes(1);
    });

    it('reads the settings only after the running update has written them', async () => {
      const adapter = new InMemorySettingsAdapter();
      const store = await createLoadedStore(adapter);
      const saved = deferred<void>();
      vi.spyOn(adapter, 'saveSettings').mockImplementationOnce(() => saved.promise);
      const getSettings = vi.spyOn(adapter, 'getSettings');

      const updating = store.getState().update({ runtimeCatalogName: 'A' });
      await flush();
      const loading = store.getState().load();
      await flush();
      expect(getSettings).not.toHaveBeenCalled();

      saved.resolve();
      await Promise.all([updating, loading]);

      expect(getSettings).toHaveBeenCalledTimes(1);
    });

    it('merges the patch into the current settings, also inside rest', async () => {
      const store = await createLoadedStore();

      await store.getState().update({ rest: { apicurioRegistryUrl: 'https://apicurio' } });
      await store.getState().update({ rest: { customMediaTypes: ['a/b'] } });

      expect(store.getState().settings.rest).toEqual({
        apicurioRegistryUrl: 'https://apicurio',
        customMediaTypes: ['a/b'],
      });
    });

    it('writes one update at a time, each merged against the result of the one before', async () => {
      const adapter = new InMemorySettingsAdapter();
      const store = await createLoadedStore(adapter);
      const firstSaved = deferred<void>();
      const saveSettings = vi.spyOn(adapter, 'saveSettings').mockImplementationOnce(() => firstSaved.promise);

      const first = store.getState().update({ runtimeCatalogName: 'A' });
      const second = store.getState().update({ testingCatalogName: 'B' });
      await vi.waitFor(() => {
        expect(saveSettings).toHaveBeenCalledTimes(1);
      });
      await flush();
      expect(saveSettings).toHaveBeenCalledTimes(1);

      firstSaved.resolve();
      await Promise.all([first, second]);

      expect(saveSettings).toHaveBeenCalledTimes(2);
      expect(saveSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ runtimeCatalogName: 'A', testingCatalogName: 'B' }),
      );
      expect(store.getState().settingsVersion).toBe(3);
    });
  });

  describe('subscribers', () => {
    it('are notified on every change, with the version going up each time', async () => {
      const store = createSettingsStore(new InMemorySettingsAdapter());
      const notified: { settingsVersion: number; runtimeCatalogName: string }[] = [];
      store.subscribe((state, previousState) => {
        if (state.settingsVersion === previousState.settingsVersion) return;
        notified.push({
          settingsVersion: state.settingsVersion,
          runtimeCatalogName: state.settings.runtimeCatalogName,
        });
      });

      await store.getState().load();
      await store.getState().update({ runtimeCatalogName: 'A' });
      await store.getState().update({ colorScheme: ColorScheme.Dark });

      expect(notified).toEqual([
        { settingsVersion: 1, runtimeCatalogName: '' },
        { settingsVersion: 2, runtimeCatalogName: 'A' },
        { settingsVersion: 3, runtimeCatalogName: 'A' },
      ]);
    });

    it('are not told about a failed save', async () => {
      const adapter = new InMemorySettingsAdapter();
      const store = await createLoadedStore(adapter);
      const versions: number[] = [];
      store.subscribe((state, previousState) => {
        if (state.settingsVersion !== previousState.settingsVersion) versions.push(state.settingsVersion);
      });
      adapter.writeError = new Error('disk full');

      await expect(store.getState().update({ runtimeCatalogName: 'X' })).rejects.toThrow('disk full');

      expect(versions).toEqual([]);
    });
  });
});
