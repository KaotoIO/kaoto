import { WebSettingsModel } from './settings.model';

/**
 * Where the settings are kept: the browser storage today, a backend or the host application later.
 * It is async because every real storage is.
 */
export interface SettingsAdapter {
  /** The saved settings, with the defaults filling every value that was never saved */
  getSettings(): Promise<WebSettingsModel>;
  saveSettings(settings: WebSettingsModel): Promise<void>;
}
