import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '../models/settings/settings.model';
import { describeSettingsAdapter } from '../test/settings-adapter-contract';
import { InMemorySettingsAdapter } from './in-memory-settings-adapter';

describeSettingsAdapter('InMemorySettingsAdapter', () => new InMemorySettingsAdapter());

describe('InMemorySettingsAdapter', () => {
  it('starts with the given settings', async () => {
    const adapter = new InMemorySettingsAdapter({ runtimeCatalogName: 'Camel Main 4.23.0' });

    expect((await adapter.getSettings()).runtimeCatalogName).toBe('Camel Main 4.23.0');
  });

  it('rejects reads and writes while their error is set', async () => {
    const adapter = new InMemorySettingsAdapter();
    adapter.readError = new Error('cannot read');
    adapter.writeError = new Error('cannot write');

    await expect(adapter.getSettings()).rejects.toThrow('cannot read');
    await expect(adapter.saveSettings(DEFAULT_SETTINGS)).rejects.toThrow('cannot write');

    adapter.readError = undefined;
    adapter.writeError = undefined;
    await expect(adapter.getSettings()).resolves.toBeDefined();
  });

  it('holds the reads back until they are released', async () => {
    const adapter = new InMemorySettingsAdapter();
    const { release } = adapter.delayReads();
    let isRead = false;

    const reading = adapter.getSettings().then(() => {
      isRead = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isRead).toBe(false);

    release();
    await reading;
    expect(isRead).toBe(true);
  });
});
