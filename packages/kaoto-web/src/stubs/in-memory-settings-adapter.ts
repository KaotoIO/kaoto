import { SettingsPatch, WebSettingsModel, withDefaultSettings } from '../models/settings/settings.model';
import { SettingsAdapter } from '../models/settings/settings-adapter';

/**
 * A `SettingsAdapter` over a variable, for tests: it behaves like the real adapters (the shared contract suite checks
 * that) without a storage, so that a test needs neither IndexedDB nor mocks.
 */
export class InMemorySettingsAdapter implements SettingsAdapter {
  /** While it is set, `getSettings` rejects with it */
  readError: Error | undefined;
  /** While it is set, `saveSettings` rejects with it */
  writeError: Error | undefined;

  private stored: WebSettingsModel;
  private readsReleased: Promise<void> = Promise.resolve();

  /** @param initial the settings to start with; the defaults fill the rest */
  constructor(initial: SettingsPatch = {}) {
    this.stored = withDefaultSettings(initial);
  }

  /** Holds every `getSettings` back until `release()`, so that a test can act while the settings are loading */
  delayReads(): { release: () => void } {
    let release!: () => void;
    this.readsReleased = new Promise((resolve) => {
      release = resolve;
    });
    return { release };
  }

  async getSettings(): Promise<WebSettingsModel> {
    await this.readsReleased;
    if (this.readError) throw this.readError;
    return withDefaultSettings(this.stored);
  }

  async saveSettings(settings: WebSettingsModel): Promise<void> {
    if (this.writeError) throw this.writeError;
    this.stored = withDefaultSettings(settings);
  }
}
