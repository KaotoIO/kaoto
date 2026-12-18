import { render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useSettingsStore, useSettingsStoreApi } from '../hooks/useSettingsStore';
import { SettingsStoreApi } from '../store/settings/settings-store';
import { InMemorySettingsAdapter } from '../stubs/in-memory-settings-adapter';
import { SettingsProvider } from './settings.provider';

const Status = () => <p data-testid="status">{useSettingsStore((state) => state.status)}</p>;

/** Collects the store of every render in which it changed */
const StoreCollector = ({ stores }: { stores: SettingsStoreApi[] }) => {
  const store = useSettingsStoreApi();
  useEffect(
    function collectStore() {
      stores.push(store);
    },
    [stores, store],
  );
  return null;
};

describe('SettingsProvider', () => {
  it('loads the settings once it is mounted', async () => {
    const adapter = new InMemorySettingsAdapter();
    const getSettings = vi.spyOn(adapter, 'getSettings');

    render(
      <SettingsProvider adapter={adapter}>
        <Status />
      </SettingsProvider>,
    );

    expect(await screen.findByText('ready')).toBeInTheDocument();
    expect(getSettings).toHaveBeenCalledTimes(1);
  });

  it('keeps one store while the adapter stays', async () => {
    const adapter = new InMemorySettingsAdapter();
    const stores: SettingsStoreApi[] = [];
    const tree = (
      <SettingsProvider adapter={adapter}>
        <StoreCollector stores={stores} />
        <Status />
      </SettingsProvider>
    );
    const { rerender } = render(tree);
    await screen.findByText('ready');

    rerender(tree);

    expect(new Set(stores).size).toBe(1);
  });

  it('builds a new store, and loads it, when the adapter changes', async () => {
    const first = new InMemorySettingsAdapter({ runtimeCatalogName: 'first' });
    const second = new InMemorySettingsAdapter({ runtimeCatalogName: 'second' });
    const stores: SettingsStoreApi[] = [];
    const Name = () => <p data-testid="name">{useSettingsStore((state) => state.settings.runtimeCatalogName)}</p>;
    const treeOf = (adapter: InMemorySettingsAdapter) => (
      <SettingsProvider adapter={adapter}>
        <StoreCollector stores={stores} />
        <Name />
      </SettingsProvider>
    );
    const { rerender } = render(treeOf(first));
    await screen.findByText('first');

    rerender(treeOf(second));

    expect(await screen.findByText('second')).toBeInTheDocument();
    expect(new Set(stores).size).toBe(2);
  });
});
