import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsProvider } from '../../providers/settings.provider';
import { InMemorySettingsAdapter } from '../../stubs/in-memory-settings-adapter';
import { stubCatalogFetch } from '../../test/catalog-library';
import { resetTestIndexedDB } from '../../test/indexed-db';
import ProjectPage from './ProjectPage';

describe('ProjectPage', () => {
  beforeEach(() => {
    resetTestIndexedDB();
    stubCatalogFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders ProjectLayout (toolbar and explorer are present)', async () => {
    render(
      <MemoryRouter initialEntries={['/workspace']}>
        <SettingsProvider adapter={new InMemorySettingsAdapter()}>
          <Routes>
            <Route path="workspace" element={<ProjectPage />} />
          </Routes>
        </SettingsProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('project-toolbar')).toBeInTheDocument();
    expect(screen.getByTestId('explorer')).toBeInTheDocument();
    // Let the files finish loading, so that nothing runs on after the test
    expect(await screen.findByTestId('explorer-empty')).toBeInTheDocument();
  });
});
