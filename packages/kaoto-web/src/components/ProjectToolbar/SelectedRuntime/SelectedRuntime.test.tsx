import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';

import { IRuntimeContext, RuntimeContext } from '../../../providers/runtime.provider';
import { SelectedRuntime } from './SelectedRuntime';

const mainCatalog: CatalogLibraryEntry = {
  name: 'Camel Main 4.20.0',
  version: '4.20.0',
  runtime: 'Main',
  fileName: 'camel-main-4.20.0.json',
};

const createContext = (overrides: Partial<IRuntimeContext> = {}): IRuntimeContext => ({
  basePath: '',
  catalogLibrary: undefined,
  catalogStatus: 'ready',
  selectedCatalog: mainCatalog,
  ...overrides,
});

const renderComponent = (runtimeContext: IRuntimeContext = createContext()) =>
  render(
    <MemoryRouter>
      <RuntimeContext.Provider value={runtimeContext}>
        <SelectedRuntime />
      </RuntimeContext.Provider>
    </MemoryRouter>,
  );

describe('SelectedRuntime', () => {
  it('shows the selected catalog by its name, which already holds the version', () => {
    renderComponent();

    expect(screen.getByTestId('runtime-selector-display')).toHaveTextContent('Camel Main 4.20.0');
  });

  it('is not an input: the catalog is changed in Settings', () => {
    renderComponent();

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('shows a placeholder when no runtime is selected', () => {
    renderComponent(createContext({ selectedCatalog: undefined }));

    expect(screen.getByTestId('runtime-selector-display')).toHaveTextContent('No runtime selected');
  });

  it('says so while the catalogs load', () => {
    renderComponent(createContext({ catalogStatus: 'loading', selectedCatalog: undefined }));

    expect(screen.getByTestId('runtime-selector-display')).toHaveTextContent('Loading catalogs');
  });

  it('says so when the catalogs could not be loaded', () => {
    renderComponent(createContext({ catalogStatus: 'error', selectedCatalog: undefined }));

    expect(screen.getByTestId('runtime-selector-display')).toHaveTextContent('Catalogs unavailable');
  });

  describe('info button', () => {
    beforeEach(async () => {
      renderComponent();
      await userEvent.click(screen.getByRole('button', { name: 'Show information' }));
    });

    it('shows toggletip content on click', () => {
      expect(screen.getByText('Catalog and version are read-only here. Change them in Settings.')).toBeInTheDocument();
    });

    it('toggletip contains a link to the settings page', () => {
      expect(screen.getByRole('link', { name: 'Go to Settings' })).toHaveAttribute('href', '/config');
    });
  });
});
