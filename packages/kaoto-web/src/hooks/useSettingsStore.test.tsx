import { render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SettingsProvider } from '../providers/settings.provider';
import { InMemorySettingsAdapter } from '../stubs/in-memory-settings-adapter';
import { errorMessage, useSettingsStore, useSettingsStoreApi } from './useSettingsStore';

const RuntimeCatalogName = () => (
  <p data-testid="name">{useSettingsStore((state) => state.settings.runtimeCatalogName)}</p>
);

describe('useSettingsStore', () => {
  it.each<[string, () => unknown]>([
    ['useSettingsStoreApi', () => useSettingsStoreApi()],
    ['useSettingsStore', () => useSettingsStore((state) => state.status)],
  ])('%s throws outside a SettingsProvider', (_name, hook) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => renderHook(hook)).toThrow(errorMessage);

    consoleError.mockRestore();
  });

  it('renders the selected value once the settings are loaded', async () => {
    render(
      <SettingsProvider adapter={new InMemorySettingsAdapter({ runtimeCatalogName: 'Camel Main 4.23.0' })}>
        <RuntimeCatalogName />
      </SettingsProvider>,
    );

    expect(await screen.findByText('Camel Main 4.23.0')).toBeInTheDocument();
  });

  it('gives the store to handlers, so that they can change the settings', async () => {
    const adapter = new InMemorySettingsAdapter();
    const { result } = renderHook(
      () => ({ store: useSettingsStoreApi(), name: useSettingsStore((s) => s.settings.runtimeCatalogName) }),
      {
        wrapper: ({ children }) => <SettingsProvider adapter={adapter}>{children}</SettingsProvider>,
      },
    );
    await vi.waitFor(() => {
      expect(result.current.store.getState().status).toBe('ready');
    });

    await result.current.store.getState().update({ runtimeCatalogName: 'X' });

    await vi.waitFor(() => {
      expect(result.current.name).toBe('X');
    });
  });
});
