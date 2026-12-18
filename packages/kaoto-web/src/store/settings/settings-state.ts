import { SettingsPatch, WebSettingsModel } from '../../models/settings/settings.model';

export interface SettingsState {
  /** The defaults until the saved settings are loaded */
  settings: WebSettingsModel;
  /**
   * 0 until the first load ends; then it goes up by one on every finished load and every saved update, and never down.
   * The editor drops a snapshot whose version is not above the last one it applied.
   */
  settingsVersion: number;
  status: 'loading' | 'ready' | 'error';
  error: Error | undefined;

  /** Loads the saved settings; it can be called again to retry */
  load(): Promise<void>;

  /**
   * Merges the patch into the settings and saves the result; the state changes only when the save succeeded.
   * Rejects with an `Error` when the settings are not loaded yet or the save fails.
   */
  update(patch: SettingsPatch): Promise<void>;
}
