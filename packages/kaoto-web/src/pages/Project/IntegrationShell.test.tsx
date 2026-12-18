import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import * as monaco from 'monaco-editor';
import { FunctionComponent, ReactNode, useEffect } from 'react';
import { MemoryRouter, NavigateFunction, Route, Routes, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IntegrationHeaderContext, ViewMode } from '../../providers/integration-header.provider';
import { fileUrl } from '../../routes/file-url';
import { indexedDbFilesStorage } from '../../services/files/indexed-db-files-storage';
import { useFilesUiStoreApi } from '../../store/files/use-files-ui-store';
import { pathOf, storedFiles, storeTestFiles, TEST_FILES, withFiles } from '../../stubs/files';
import { stubRouteVisualization } from '../../stubs/route-visualization-stub';
import { resetTestIndexedDB } from '../../test/indexed-db';
import IntegrationShell from './IntegrationShell';

let routeVisualization: ReturnType<typeof stubRouteVisualization>;
const editOnCanvas = (code: string) => {
  routeVisualization.editOnCanvas(code);
};

const contentOf = (id: string) => TEST_FILES.find((file) => file.id === id)!.content;

/** The URL of a test file by its id, or of the path for anything else */
const urlOf = (idOrPath: string) => fileUrl(TEST_FILES.find((file) => file.id === idOrPath)?.path ?? idOrPath);

beforeEach(() => {
  routeVisualization = stubRouteVisualization();
});

const mockSetBreadcrumbItems = vi.fn();
const mockSetCurrent = vi.fn();
const mockSetViewMode = vi.fn();

const renderWithContext = (fileId = 'main-flow', viewMode: ViewMode = 'design', extra?: ReactNode) =>
  render(
    <IntegrationHeaderContext.Provider
      value={{
        breadcrumbItems: [],
        current: '',
        viewMode,
        setViewMode: mockSetViewMode,
        setBreadcrumbItems: mockSetBreadcrumbItems,
        setCurrent: mockSetCurrent,
      }}
    >
      <MemoryRouter initialEntries={[urlOf(fileId)]}>
        {withFiles(
          <>
            {extra}
            <Routes>
              <Route path="/workspace" element={<div data-testid="workspace-page" />} />
              <Route path="/workspace/file/*" element={<IntegrationShell />} />
            </Routes>
          </>,
        )}
      </MemoryRouter>
    </IntegrationHeaderContext.Provider>,
  );

/** Renames the test file with the id through the files UI store on a click */
const RenameButton: FunctionComponent<{ id: string; to: string }> = ({ id, to }) => {
  const store = useFilesUiStoreApi();
  const rename = () => {
    const entry = store.getState().entries.find((candidate) => candidate.path === pathOf(id))!;
    void store.getState().moveFile(entry.key, to);
  };
  return <button onClick={rename}>rename</button>;
};

/** Rendered inside the router to hand its navigate function to the test */
const NavCapture: FunctionComponent<{ onNavigate: (navigate: NavigateFunction) => void }> = ({ onNavigate }) => {
  const navigate = useNavigate();
  useEffect(() => {
    onNavigate(navigate);
  }, [navigate, onNavigate]);
  return null;
};

describe('IntegrationShell', () => {
  beforeEach(async () => {
    resetTestIndexedDB();
    await storeTestFiles();
    mockSetBreadcrumbItems.mockClear();
    mockSetCurrent.mockClear();
    mockSetViewMode.mockClear();
  });

  afterEach(() => {
    cleanup();
    // The shell closes the document of every text file it showed; Monaco models are global
    expect(monaco.editor.getModels()).toEqual([]);
  });

  describe('header bar', () => {
    it.each<[string, ViewMode, string]>([
      ['main-flow', 'design', 'main-flow.camel.yaml'],
      ['main-flow', 'code', 'main-flow.camel.yaml'],
      ['schema', 'design', 'schema.xsd'],
    ])('shows the open file %s as a tab in the %s view', async (fileId, viewMode, name) => {
      renderWithContext(fileId, viewMode);

      expect(await screen.findByRole('tab', { name, selected: true })).toBeInTheDocument();
    });

    it('shows no header bar while the files are loading', async () => {
      renderWithContext('main-flow');

      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
      await screen.findByTestId('route-visualization');
    });

    it('shows no header bar for a file that does not exist', async () => {
      renderWithContext('missing-file');

      expect(await screen.findByText('The file does not exist')).toBeInTheDocument();
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    });

    it('closes the open file and leads to the workspace', async () => {
      const user = userEvent.setup();
      renderWithContext('main-flow');
      await screen.findByTestId('route-visualization');

      await user.click(screen.getByRole('button', { name: 'Close main-flow.camel.yaml' }));

      expect(await screen.findByTestId('workspace-page')).toBeInTheDocument();
    });

    it('copies the content of the open file, with an edit made on the canvas', async () => {
      const user = userEvent.setup();
      const writeText = vi.spyOn(navigator.clipboard, 'writeText');
      renderWithContext('main-flow');
      await screen.findByTestId('route-visualization');
      await user.click(screen.getByRole('button', { name: 'Copy to clipboard' }));
      expect(writeText).toHaveBeenLastCalledWith(contentOf('main-flow'));

      editOnCanvas('- route:\n    id: edited\n');
      await waitFor(async () => {
        expect((await storedFiles()).find((file) => file.path === pathOf('main-flow'))?.content).toBe(
          '- route:\n    id: edited\n',
        );
      });
      await user.click(screen.getByRole('button', { name: /^Cop/ }));

      expect(writeText).toHaveBeenLastCalledWith('- route:\n    id: edited\n');
    });
  });

  it('renders the shell and body', async () => {
    renderWithContext();
    expect(screen.getByTestId('integration-shell')).toBeInTheDocument();
    expect(screen.getByTestId('integration-body')).toBeInTheDocument();
    expect(await screen.findByTestId('route-visualization')).toBeInTheDocument();
  });

  it('does not render its own toolbar — switcher is in ProjectToolbar', async () => {
    renderWithContext();
    expect(screen.queryByTestId('integration-shell-toolbar')).not.toBeInTheDocument();
    expect(await screen.findByTestId('route-visualization')).toBeInTheDocument();
  });

  it('shows a loading state until the files are loaded', async () => {
    renderWithContext();
    expect(screen.getByRole('img', { name: 'Loading' })).toBeInTheDocument();
    expect(await screen.findByTestId('route-visualization')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Loading' })).not.toBeInTheDocument();
  });

  it('publishes full folder path as breadcrumb to context on mount', async () => {
    renderWithContext('main-flow');
    await waitFor(() => {
      expect(mockSetCurrent).toHaveBeenLastCalledWith('main-flow.camel.yaml');
    });
    expect(mockSetBreadcrumbItems).toHaveBeenLastCalledWith([{ label: 'integrations', href: '/workspace' }]);
  });

  it('publishes deep nested path for deeply nested files', async () => {
    renderWithContext('kafka-consumer');
    await waitFor(() => {
      expect(mockSetCurrent).toHaveBeenLastCalledWith('kafka-consumer.camel.yaml');
    });
    expect(mockSetBreadcrumbItems).toHaveBeenLastCalledWith([
      { label: 'integrations', href: '/workspace' },
      { label: 'routes', href: '/workspace' },
      { label: 'async', href: '/workspace' },
    ]);
  });

  it('publishes no breadcrumb while the files are loading', () => {
    renderWithContext('main-flow');
    expect(mockSetBreadcrumbItems).toHaveBeenLastCalledWith([]);
    expect(mockSetCurrent).toHaveBeenLastCalledWith('');
  });

  it('tells that a file does not exist and publishes no breadcrumb for it', async () => {
    renderWithContext('unknown-id');

    expect(await screen.findByText('The file does not exist')).toBeInTheDocument();
    expect(mockSetBreadcrumbItems).toHaveBeenLastCalledWith([]);
    expect(mockSetCurrent).toHaveBeenLastCalledWith('');
    expect(screen.queryByTestId('route-visualization')).not.toBeInTheDocument();
  });

  it('resets the view mode only once per opened file', async () => {
    renderWithContext('main-flow');
    await waitFor(() => {
      expect(mockSetCurrent).toHaveBeenLastCalledWith('main-flow.camel.yaml');
    });
    expect(mockSetViewMode).toHaveBeenCalledTimes(1);
  });

  it('resets viewMode to design once the file is loaded', async () => {
    renderWithContext('main-flow');

    expect(await screen.findByTestId('route-visualization')).toBeInTheDocument();
    expect(mockSetViewMode).toHaveBeenCalledWith('design');
  });

  it('resets viewMode to design when navigating to a different file', async () => {
    // NavCapture is rendered inside the same MemoryRouter so navigate() works in context.
    let navigateTo: (path: string) => void = () => {};
    renderWithContext('error-handler', 'code', <NavCapture onNavigate={(navigate) => (navigateTo = navigate)} />);
    await waitFor(() => {
      expect(mockSetCurrent).toHaveBeenLastCalledWith('error-handler.camel.yaml');
    });
    mockSetViewMode.mockClear();
    act(() => {
      navigateTo(urlOf('main-flow'));
    });
    expect(mockSetViewMode).toHaveBeenCalledWith('design');
  });

  it('keeps the view mode and follows the open file when it is renamed', async () => {
    const user = userEvent.setup();
    renderWithContext('error-handler', 'code', <RenameButton id="error-handler" to="integrations/errors.camel.yaml" />);
    await waitFor(() => {
      expect(mockSetCurrent).toHaveBeenLastCalledWith('error-handler.camel.yaml');
    });
    mockSetViewMode.mockClear();

    await user.click(screen.getByRole('button', { name: 'rename' }));

    await waitFor(() => {
      expect(mockSetCurrent).toHaveBeenLastCalledWith('errors.camel.yaml');
    });
    expect(mockSetViewMode).not.toHaveBeenCalled();
    expect(routeVisualization.mountCount()).toBe(1);
  });

  it('clears context on unmount', async () => {
    const { unmount } = renderWithContext('main-flow');
    await screen.findByTestId('route-visualization');
    unmount();
    expect(mockSetBreadcrumbItems).toHaveBeenLastCalledWith([]);
    expect(mockSetCurrent).toHaveBeenLastCalledWith('');
  });

  it('renders the route visualization in design mode without an integration header', async () => {
    render(
      <MemoryRouter initialEntries={[urlOf('main-flow')]}>
        {withFiles(
          <Routes>
            <Route path="/workspace/file/*" element={<IntegrationShell />} />
          </Routes>,
        )}
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('route-visualization')).toHaveAttribute('data-code', contentOf('main-flow'));
  });

  it('renders the route visualization with the stored content in design mode', async () => {
    renderWithContext('main-flow');
    const canvas = await screen.findByTestId('route-visualization');
    expect(canvas).toHaveAttribute('data-code', contentOf('main-flow'));
    const { catalogUrl } = routeVisualization.spy.mock.lastCall![0];
    expect(catalogUrl).toMatch(/^\/.*camel-catalog\/index\.json$/);
  });

  it('renders a Citrus test on the canvas', async () => {
    renderWithContext('order-test');
    expect(await screen.findByTestId('route-visualization')).toHaveAttribute('data-code', contentOf('order-test'));
    expect(screen.queryByRole('textbox', { name: 'Code' })).not.toBeInTheDocument();
  });

  it.each(['schema', 'mapping', 'order-template'])('opens the document %s in the text editor', async (fileId) => {
    renderWithContext(fileId);

    expect(await screen.findByRole('textbox', { name: 'Code' })).toHaveValue(contentOf(fileId));
    expect(screen.queryByTestId('route-visualization')).not.toBeInTheDocument();
  });

  it('opens a document in the text editor in every view mode', async () => {
    renderWithContext('schema', 'code');

    expect(await screen.findByRole('textbox', { name: 'Code' })).toBeInTheDocument();
  });

  it('shows the code of a route in code mode and keeps its canvas mounted but hidden', async () => {
    renderWithContext('main-flow', 'code');

    expect(await screen.findByRole('textbox', { name: 'Code' })).toHaveValue(contentOf('main-flow'));
    expect(screen.getByTestId('route-visualization')).not.toBeVisible();
  });

  it('shows the content of the newly selected file when switching', async () => {
    let navigateTo: (path: string) => void = () => {};
    renderWithContext('error-handler', 'design', <NavCapture onNavigate={(navigate) => (navigateTo = navigate)} />);
    expect(await screen.findByTestId('route-visualization')).toHaveAttribute('data-code', contentOf('error-handler'));
    act(() => {
      navigateTo(urlOf('main-flow'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('route-visualization')).toHaveAttribute('data-code', contentOf('main-flow'));
    });
  });

  it('opens a file whose path needs encoding in the URL', async () => {
    await indexedDbFilesStorage.createFile('my folder/a#b?.camel.yaml', '- route: {}\n');

    renderWithContext('my folder/a#b?.camel.yaml');

    expect(await screen.findByTestId('route-visualization')).toHaveAttribute('data-code', '- route: {}\n');
  });

  it('keeps the canvas mounted when switching files so the catalog is not reloaded', async () => {
    let navigateTo: (path: string) => void = () => {};
    renderWithContext('error-handler', 'design', <NavCapture onNavigate={(navigate) => (navigateTo = navigate)} />);
    await screen.findByTestId('route-visualization');
    act(() => {
      navigateTo(urlOf('main-flow'));
    });
    expect(routeVisualization.mountCount()).toBe(1);
  });

  describe('saving', () => {
    // clearMocks keeps the mocked implementations, and the store is shared by all tests
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const storedContent = async (id: string) => (await storedFiles()).find((file) => file.path === pathOf(id))?.content;

    it('stores the code edited on the canvas', async () => {
      renderWithContext('main-flow');
      await screen.findByTestId('route-visualization');

      editOnCanvas('- route:\n    id: edited\n');

      await waitFor(async () => {
        expect(await storedContent('main-flow')).toBe('- route:\n    id: edited\n');
      });
      expect(screen.getByTestId('route-visualization')).toHaveAttribute('data-code', '- route:\n    id: edited\n');
    });

    it('stores the text edited in the text editor', async () => {
      renderWithContext('order-template');
      const editor = await screen.findByRole('textbox', { name: 'Code' });

      fireEvent.change(editor, { target: { value: '{ "order": 1 }' } });

      await waitFor(async () => {
        expect(await storedContent('order-template')).toBe('{ "order": 1 }');
      });
    });

    it('leaves no model once the route file closes', async () => {
      const user = userEvent.setup();
      renderWithContext('main-flow');
      await screen.findByTestId('route-visualization');
      await waitFor(() => {
        expect(monaco.editor.getModels()).toHaveLength(1);
      });

      await user.click(screen.getByRole('button', { name: 'Close main-flow.camel.yaml' }));

      expect(await screen.findByTestId('workspace-page')).toBeInTheDocument();
      expect(monaco.editor.getModels()).toEqual([]);
    });

    it('saves a pending canvas edit to its own file when another route file opens', async () => {
      let navigateTo: (path: string) => void = () => {};
      renderWithContext('main-flow', 'design', <NavCapture onNavigate={(navigate) => (navigateTo = navigate)} />);
      await screen.findByTestId('route-visualization');
      await waitFor(() => {
        expect(monaco.editor.getModels()).toHaveLength(1);
      });
      editOnCanvas('- route:\n    id: edited\n');

      act(() => {
        navigateTo(urlOf('error-handler'));
      });

      await waitFor(async () => {
        expect(await storedContent('main-flow')).toBe('- route:\n    id: edited\n');
      });
      expect(await storedContent('error-handler')).toBe(contentOf('error-handler'));
      await waitFor(() => {
        expect(screen.getByTestId('route-visualization')).toHaveAttribute('data-code', contentOf('error-handler'));
      });
      expect(monaco.editor.getModels()).toHaveLength(1);
      expect(routeVisualization.mountCount()).toBe(1);
    });

    it('leaves no model once the text file closes', async () => {
      const user = userEvent.setup();
      renderWithContext('order-template');
      await screen.findByRole('textbox', { name: 'Code' });
      expect(monaco.editor.getModels()).toHaveLength(1);

      await user.click(screen.getByRole('button', { name: 'Close order-template.json' }));

      expect(await screen.findByTestId('workspace-page')).toBeInTheDocument();
      expect(monaco.editor.getModels()).toEqual([]);
    });

    it('saves a pending edit to its own file when another text file opens', async () => {
      let navigateTo: (path: string) => void = () => {};
      renderWithContext('schema', 'design', <NavCapture onNavigate={(navigate) => (navigateTo = navigate)} />);
      const editor = await screen.findByRole('textbox', { name: 'Code' });
      fireEvent.change(editor, { target: { value: '<xs:schema/>' } });

      act(() => {
        navigateTo(urlOf('order-template'));
      });

      await waitFor(async () => {
        expect(await storedContent('schema')).toBe('<xs:schema/>');
      });
      expect(await storedContent('order-template')).toBe(contentOf('order-template'));
      await waitFor(() => {
        expect(monaco.editor.getModels().map((model) => model.getLanguageId())).toEqual(['json']);
      });
    });

    it('does not store the code again when the canvas reports the code it was given', async () => {
      const updateFile = vi.spyOn(indexedDbFilesStorage, 'writeFile');
      renderWithContext('main-flow');
      await screen.findByTestId('route-visualization');

      editOnCanvas(contentOf('main-flow'));

      expect(updateFile).not.toHaveBeenCalled();
    });

    it('keeps the edits of a file after switching to another file and back', async () => {
      let navigateTo: (path: string) => void = () => {};
      renderWithContext('main-flow', 'design', <NavCapture onNavigate={(navigate) => (navigateTo = navigate)} />);
      await screen.findByTestId('route-visualization');
      editOnCanvas('edited main-flow');
      await waitFor(async () => {
        expect(await storedContent('main-flow')).toBe('edited main-flow');
      });

      act(() => {
        navigateTo(urlOf('error-handler'));
      });
      act(() => {
        navigateTo(urlOf('main-flow'));
      });

      expect(screen.getByTestId('route-visualization')).toHaveAttribute('data-code', 'edited main-flow');
      expect(await storedContent('error-handler')).toBe(contentOf('error-handler'));
    });

    it('shows the stored edits once a rename opens the file in the text editor', async () => {
      const user = userEvent.setup();
      renderWithContext('main-flow', 'design', <RenameButton id="main-flow" to="integrations/main-flow.yaml" />);
      await screen.findByTestId('route-visualization');
      editOnCanvas('- route:\n    id: edited\n');
      await waitFor(async () => {
        expect(await storedContent('main-flow')).toBe('- route:\n    id: edited\n');
      });

      await user.click(screen.getByRole('button', { name: 'rename' }));

      expect(await screen.findByRole('textbox', { name: 'Code' })).toHaveValue('- route:\n    id: edited\n');
    });

    it('stores a pending edit and shows it once a rename opens the file on the canvas', async () => {
      const user = userEvent.setup();
      renderWithContext('schema', 'design', <RenameButton id="schema" to="resources/schema.camel.yaml" />);
      const editor = await screen.findByRole('textbox', { name: 'Code' });
      fireEvent.change(editor, { target: { value: '- route: {}\n' } });

      await user.click(screen.getByRole('button', { name: 'rename' }));

      await waitFor(() => {
        expect(screen.getByTestId('route-visualization')).toHaveAttribute('data-code', '- route: {}\n');
      });
      // A file without line breaks is saved with those of the platform: compare the content, not the line breaks
      const stored = await indexedDbFilesStorage.readFile('resources/schema.camel.yaml');
      expect(stored?.replace(/\r\n/g, '\n')).toBe('- route: {}\n');
    });

    it('shows an error when the code cannot be stored and hides it on close', async () => {
      vi.spyOn(indexedDbFilesStorage, 'writeFile').mockRejectedValue(new Error('quota exceeded'));
      const user = userEvent.setup();
      renderWithContext('main-flow');
      await screen.findByTestId('route-visualization');

      editOnCanvas('edited');

      const notification = await screen.findByTestId('integration-save-error');
      expect(notification).toHaveTextContent('Could not save the file');
      expect(notification).toHaveTextContent('quota exceeded');

      await user.click(screen.getByRole('button', { name: /close notification/i }));
      expect(screen.queryByTestId('integration-save-error')).not.toBeInTheDocument();
    });

    it('hides the error after the next edit is stored', async () => {
      vi.spyOn(indexedDbFilesStorage, 'writeFile').mockRejectedValueOnce('blocked by the browser');
      renderWithContext('main-flow');
      await screen.findByTestId('route-visualization');

      editOnCanvas('first');
      expect(await screen.findByTestId('integration-save-error')).toHaveTextContent('blocked by the browser');

      editOnCanvas('second');

      await waitFor(() => {
        expect(screen.queryByTestId('integration-save-error')).not.toBeInTheDocument();
      });
      expect(await storedContent('main-flow')).toBe('second');
    });
  });

  it('redirects to the workspace without a file path', () => {
    renderWithContext('');
    expect(screen.getByTestId('workspace-page')).toBeInTheDocument();
    expect(screen.queryByTestId('integration-shell')).not.toBeInTheDocument();
  });
});
