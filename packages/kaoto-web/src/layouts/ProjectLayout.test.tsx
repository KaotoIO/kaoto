import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';

import { useRuntimeContext } from '../hooks/useRuntimeContext';
import { SettingsProvider } from '../providers/settings.provider';
import { useFilesUiStore } from '../store/files/use-files-ui-store';
import { storeTestFiles } from '../stubs/files';
import { InMemorySettingsAdapter } from '../stubs/in-memory-settings-adapter';
import { stubCatalogFetch } from '../test/catalog-library';
import { resetTestIndexedDB } from '../test/indexed-db';
import { ProjectLayout } from './ProjectLayout';

interface RenderLayoutOptions {
  outlet?: React.ReactElement;
  path?: string;
  adapter?: InMemorySettingsAdapter;
}

const renderLayout = ({
  outlet = <div data-testid="outlet-content">Outlet</div>,
  path = '/workspace',
  adapter = new InMemorySettingsAdapter(),
}: RenderLayoutOptions = {}) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <SettingsProvider adapter={adapter}>
        <Routes>
          <Route path="workspace" element={<ProjectLayout />}>
            <Route index element={outlet} />
            <Route path="file/*" element={outlet} />
          </Route>
        </Routes>
      </SettingsProvider>
    </MemoryRouter>,
  );

describe('ProjectLayout', () => {
  beforeEach(() => {
    resetTestIndexedDB();
    localStorage.clear();
    stubCatalogFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('provides the stored files to outlet children', async () => {
    await storeTestFiles();
    const FilesConsumer = () => {
      // Throws if the files store is not in the tree
      const entries = useFilesUiStore((state) => state.entries);
      return (
        <div data-testid="files-consumer">
          {entries.some((entry) => entry.path === 'integrations/main-flow.camel.yaml') ? 'stored' : ''}
        </div>
      );
    };

    renderLayout({ outlet: <FilesConsumer /> });

    expect(await screen.findByText('stored')).toBeInTheDocument();
  });

  it.each([
    ['project toolbar', 'project-toolbar'],
    ['explorer sidebar', 'explorer'],
    ['outlet content', 'outlet-content'],
  ])('renders the %s once the settings are loaded', async (_label, testId) => {
    renderLayout();
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
    // Let the files finish loading, so that nothing runs on after the test
    expect(await screen.findByTestId('explorer-empty')).toBeInTheDocument();
  });

  it('renders toolbar before explorer in the DOM', async () => {
    const { container } = renderLayout();
    expect(await screen.findByTestId('explorer-empty')).toBeInTheDocument();
    const toolbar = container.querySelector('[data-testid="project-toolbar"]')!;
    const explorer = container.querySelector('[data-testid="explorer"]')!;
    expect(toolbar.compareDocumentPosition(explorer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('provides RuntimeContext to outlet children', async () => {
    const RuntimeConsumer = () => {
      useRuntimeContext(); // throws if RuntimeProvider is not in the tree
      return <div data-testid="runtime-consumer">ok</div>;
    };

    renderLayout({ outlet: <RuntimeConsumer /> });

    expect(await screen.findByTestId('runtime-consumer')).toBeInTheDocument();
    expect(await screen.findByTestId('explorer-empty')).toBeInTheDocument();
  });

  it('gives the open file to the RuntimeContext through the nested file route', async () => {
    const SelectedName = () => <p data-testid="selected-name">{useRuntimeContext().selectedCatalog?.name}</p>;
    const adapter = new InMemorySettingsAdapter({
      runtimeCatalogName: 'Camel Main 4.23.0',
      testingCatalogName: 'Citrus 4.8.0',
    });

    renderLayout({ outlet: <SelectedName />, path: '/workspace/file/order.citrus.yaml', adapter });

    await waitFor(() => expect(screen.getByTestId('selected-name')).toHaveTextContent('Citrus 4.8.0'));
    expect(await screen.findByTestId('explorer-empty')).toBeInTheDocument();
  });

  it('shares the width of the explorer with the toolbar, also while it is resized', async () => {
    renderLayout();
    const layout = await screen.findByTestId('project-layout');
    expect(layout.style.getPropertyValue('--cs-explorer-inline-size')).toBe('240px');

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Resize explorer panel' }), { clientX: 100 });
    fireEvent.mouseMove(document, { clientX: 160 });
    fireEvent.mouseUp(document);

    expect(layout.style.getPropertyValue('--cs-explorer-inline-size')).toBe('300px');
    expect(await screen.findByTestId('explorer-empty')).toBeInTheDocument();
  });

  it('keeps the width of the explorer for the next visit', async () => {
    const { unmount } = renderLayout();
    await screen.findByTestId('project-layout');
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Resize explorer panel' }), { clientX: 100 });
    fireEvent.mouseMove(document, { clientX: 180 });
    fireEvent.mouseUp(document);
    expect(await screen.findByTestId('explorer-empty')).toBeInTheDocument();
    unmount();

    renderLayout();

    const layout = await screen.findByTestId('project-layout');
    expect(layout.style.getPropertyValue('--cs-explorer-inline-size')).toBe('320px');
    expect(await screen.findByTestId('explorer-empty')).toBeInTheDocument();
  });
});
