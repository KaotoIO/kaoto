import {
  SETTINGS_KEYS,
  SettingsPatch,
  WebSettingsModel,
  withDefaultSettings,
} from '../../models/settings/settings.model';
import { SettingsAdapter } from '../../models/settings/settings-adapter';
import { IndexedDbService, indexedDbService, observeCompletion, SETTINGS_STORE } from '../indexed-db';

/**
 * Keeps the settings in IndexedDB through the shared database connection, as one record of the `settings` table per
 * setting: the key is the name the setting has in the schema, the record its value. Reads and writes take the whole
 * set in one transaction, so a save leaves no half-written settings behind.
 */
export class IndexedDbSettingsAdapter implements SettingsAdapter {
  constructor(private readonly dbService: IndexedDbService = indexedDbService) {}

  async getSettings(): Promise<WebSettingsModel> {
    const { db } = await this.dbService.connect();
    const tx = db.transaction(SETTINGS_STORE, 'readonly');
    observeCompletion(tx);
    const store = tx.objectStore(SETTINGS_STORE);

    const values = await Promise.all(SETTINGS_KEYS.map((key) => store.get(key) as Promise<unknown>));
    await tx.done;

    const stored = SETTINGS_KEYS.reduce<Record<string, unknown>>((settings, key, index) => {
      if (values[index] !== undefined) settings[key] = values[index];
      return settings;
    }, {});

    return withDefaultSettings(stored as SettingsPatch);
  }

  async saveSettings(settings: WebSettingsModel): Promise<void> {
    const { db } = await this.dbService.connect();
    const tx = db.transaction(SETTINGS_STORE, 'readwrite');
    observeCompletion(tx);
    const store = tx.objectStore(SETTINGS_STORE);

    await Promise.all(SETTINGS_KEYS.map((key) => store.put(settings[key], key)));
    await tx.done;
  }
}

/** The default adapter for kaoto-web */
export const indexedDbSettingsAdapter = new IndexedDbSettingsAdapter();
