import { ColorScheme } from '@kaoto/kaoto/models';
import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, withDefaultSettings } from '../models/settings/settings.model';
import { SettingsAdapter } from '../models/settings/settings-adapter';

/**
 * The behaviour every `SettingsAdapter` shares, run against each adapter, so that the in-memory adapter of the tests
 * behaves like the real ones.
 *
 * @param create builds an adapter with nothing saved; it is called once per test
 */
export const describeSettingsAdapter = (
  name: string,
  create: () => SettingsAdapter | Promise<SettingsAdapter>,
): void => {
  describe(`${name} (settings adapter contract)`, () => {
    let adapter: SettingsAdapter;

    beforeEach(async () => {
      adapter = await create();
    });

    it('returns the defaults when nothing was saved', async () => {
      expect(await adapter.getSettings()).toEqual(DEFAULT_SETTINGS);
    });

    it('returns what was saved', async () => {
      const settings = withDefaultSettings({
        catalogUrl: 'https://localhost:8080/index.json',
        colorScheme: ColorScheme.Dark,
        rest: { apicurioRegistryUrl: 'https://apicurio', customMediaTypes: ['application/vnd.api+json'] },
      });

      await adapter.saveSettings(settings);

      expect(await adapter.getSettings()).toEqual(settings);
    });

    it('returns copies, so that changing them does not change what was saved', async () => {
      const first = await adapter.getSettings();
      first.catalogUrl = 'changed';
      first.rest.customMediaTypes.push('a/b');

      expect(await adapter.getSettings()).toEqual(DEFAULT_SETTINGS);
    });
  });
};
