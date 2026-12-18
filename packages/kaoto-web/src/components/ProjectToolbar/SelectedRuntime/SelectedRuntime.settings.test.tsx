import { render, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RuntimeProvider } from '../../../providers/runtime.provider';
import { SettingsContext } from '../../../providers/settings.provider';
import { fileUrl } from '../../../routes/file-url';
import { createSettingsStore } from '../../../store/settings/settings-store';
import { InMemorySettingsAdapter } from '../../../stubs/in-memory-settings-adapter';
import { stubCatalogFetch } from '../../../test/catalog-library';
import { SelectedRuntime } from './SelectedRuntime';

/** The store is made here, so that a test can change the settings the way the settings page does */
const renderToolbarAt = (path: string, adapter = new InMemorySettingsAdapter()) => {
  const settingsStore = createSettingsStore(adapter);
  void settingsStore.getState().load();

  render(
    <MemoryRouter initialEntries={[path]}>
      <SettingsContext.Provider value={settingsStore}>
        <Routes>
          <Route
            path="workspace"
            element={
              <RuntimeProvider>
                <SelectedRuntime />
              </RuntimeProvider>
            }
          >
            <Route path="file/*" element={null} />
          </Route>
        </Routes>
      </SettingsContext.Provider>
    </MemoryRouter>,
  );

  return settingsStore;
};

const label = () => screen.getByTestId('runtime-selector-display');

describe('SelectedRuntime over the settings', () => {
  beforeEach(() => {
    stubCatalogFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the saved catalog of an integration, and follows the settings when they change', async () => {
    const settingsStore = renderToolbarAt(
      fileUrl('flow.camel.yaml'),
      new InMemorySettingsAdapter({ runtimeCatalogName: 'Camel Main 4.23.0' }),
    );
    await waitFor(() => {
      expect(label()).toHaveTextContent('Camel Main 4.23.0');
    });

    await act(() => settingsStore.getState().update({ runtimeCatalogName: 'Camel Quarkus 3.20.0' }));

    await waitFor(() => {
      expect(label()).toHaveTextContent('Camel Quarkus 3.20.0');
    });
  });

  it('shows the saved testing catalog of a Citrus test file, and not the runtime one', async () => {
    const settingsStore = renderToolbarAt(
      fileUrl('orders/order.citrus.yaml'),
      new InMemorySettingsAdapter({ runtimeCatalogName: 'Camel Main 4.23.0', testingCatalogName: 'Citrus 4.8.0' }),
    );
    await waitFor(() => {
      expect(label()).toHaveTextContent('Citrus 4.8.0');
    });

    await act(() => settingsStore.getState().update({ testingCatalogName: 'Citrus 4.9.0' }));

    await waitFor(() => {
      expect(label()).toHaveTextContent('Citrus 4.9.0');
    });
  });

  it('shows the default catalog until a catalog is saved', async () => {
    renderToolbarAt(fileUrl('flow.camel.yaml'));

    await waitFor(() => {
      expect(label()).toHaveTextContent('Camel Main 4.20.0.redhat-00010');
    });
  });
});
