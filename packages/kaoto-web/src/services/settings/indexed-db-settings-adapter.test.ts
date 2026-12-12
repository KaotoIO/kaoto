import { randomUUID } from 'node:crypto';

import { ColorScheme, NodeLabelType, NodeToolbarTrigger } from '@kaoto/kaoto/models';
import { openDB } from 'idb';

import { SETTINGS_KEYS, WebSettingsModel, withDefaultSettings } from '../../models/settings/settings.model';
import { resetTestIndexedDB } from '../../test/indexed-db';
import { describeSettingsAdapter } from '../../test/settings-adapter-contract';
import { IndexedDbService } from '../indexed-db';
import { IndexedDbSettingsAdapter } from './indexed-db-settings-adapter';

const services: IndexedDbService[] = [];

/** An adapter over a fresh database; the service is closed after the test */
const createAdapter = (): IndexedDbSettingsAdapter => {
  resetTestIndexedDB();
  const dbService = new IndexedDbService();
  services.push(dbService);
  return new IndexedDbSettingsAdapter(dbService);
};

describe('IndexedDbSettingsAdapter', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', { randomUUID });
  });

  afterEach(() => {
    for (const dbService of services.splice(0)) dbService.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describeSettingsAdapter('IndexedDbSettingsAdapter', createAdapter);

  it('keeps the settings for the next visit', async () => {
    const adapter = createAdapter();
    await adapter.saveSettings(withDefaultSettings({ nodeLabel: NodeLabelType.Id }));
    services[0].close();

    const nextVisit = new IndexedDbSettingsAdapter(new IndexedDbService());

    expect((await nextVisit.getSettings()).nodeLabel).toBe(NodeLabelType.Id);
    // The service of the next visit is not in `services`; it is closed with the database reset of the next test
  });

  it('writes one record of the settings table per setting, named as in the schema', async () => {
    const adapter = createAdapter();
    await adapter.saveSettings(
      withDefaultSettings({ catalogUrl: 'https://stored', rest: { apicurioRegistryUrl: 'https://apicurio' } }),
    );

    const db = await openDB('kaoto');
    expect([...(await db.getAllKeys('settings'))].sort()).toEqual([...SETTINGS_KEYS].sort());
    expect(await db.get('settings', 'catalogUrl')).toBe('https://stored');
    expect(await db.get('settings', 'colorScheme')).toBe(ColorScheme.Auto);
    expect(await db.get('settings', 'rest')).toEqual({
      apicurioRegistryUrl: 'https://apicurio',
      customMediaTypes: [],
    });
    expect(await db.get('meta', 'settings')).toBeUndefined();
    db.close();
  });

  it('fills in the defaults for a stored record that misses values', async () => {
    const adapter = createAdapter();
    await adapter.saveSettings({
      catalogUrl: 'https://stored',
      rest: { apicurioRegistryUrl: 'https://apicurio' },
    } as unknown as WebSettingsModel);

    const settings = await adapter.getSettings();

    expect(settings.catalogUrl).toBe('https://stored');
    expect(settings.rest).toEqual({ apicurioRegistryUrl: 'https://apicurio', customMediaTypes: [] });
    expect(settings.nodeToolbarTrigger).toBe(NodeToolbarTrigger.onHover);
    expect(settings.colorScheme).toBe(ColorScheme.Auto);
  });
});
