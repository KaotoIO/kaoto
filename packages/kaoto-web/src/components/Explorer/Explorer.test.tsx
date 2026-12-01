import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useEffect } from 'react';
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useOpenFile } from '../../hooks/useOpenFile';
import { fileUrl } from '../../routes/file-url';
import { indexedDbFilesStorage } from '../../services/files/indexed-db-files-storage';
import {
  pathOf,
  storedFiles,
  storedFolders,
  storedPaths,
  storeTestFiles,
  TEST_FILES,
  withFiles,
} from '../../stubs/files';
import { resetTestIndexedDB } from '../../test/indexed-db';
import { VirtuosoTestViewport } from '../../test/virtuoso';
import { buildTree } from './build-tree';
import { Explorer } from './Explorer';
import { filterFiles } from './filterFiles';

const TREE = buildTree(TEST_FILES.map(({ id, path }) => ({ key: id, kind: 'file' as const, path })));

/** Expects the test file with the id to be stored at the path, and no more at its old path when it moved */
const expectStoredAt = async (id: string, path: string) => {
  const paths = await storedPaths();
  expect(paths).toContain(path);
  if (path !== pathOf(id)) expect(paths).not.toContain(pathOf(id));
};

/** Stands in for the handler the project layout passes; the resizing itself is tested with `usePanelResizer` */
const onResizerMouseDown = vi.fn();

/** The Explorer in a viewport of the given height; the default shows every row of the test projects */
const ExplorerUnderTest = ({ viewportHeight }: { viewportHeight?: number }) => (
  <VirtuosoTestViewport viewportHeight={viewportHeight}>
    <Explorer onResizerMouseDown={onResizerMouseDown} />
  </VirtuosoTestViewport>
);

/** Serves the starter template of a Camel Route YAML from the catalog, as the Create new file dialog loads it */
const stubStarterTemplates = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn((url: URL) => {
      const { pathname } = url;
      if (pathname === '/camel-catalog/index.json') {
        return Promise.resolve(new Response(JSON.stringify({ starterTemplates: 'starter-templates/index-1.json' })));
      }
      if (pathname === '/camel-catalog/starter-templates/index-1.json') {
        return Promise.resolve(
          new Response(JSON.stringify({ catalogs: { 'camel-route-yaml': { file: 'camel-route-yaml-hash.yaml' } } })),
        );
      }
      return Promise.resolve(new Response('- route:\n    id: route-1\n'));
    }),
  );

const renderComponent = (viewportHeight?: number) =>
  render(
    <MemoryRouter initialEntries={['/workspace']}>
      <Routes>
        <Route path="/workspace" element={withFiles(<ExplorerUnderTest viewportHeight={viewportHeight} />)} />
      </Routes>
    </MemoryRouter>,
  );

/** Keeps the URL on the open file, as the page of the open file does */
const OpenFileFollower = () => {
  useOpenFile();
  return null;
};

/**
 * Renders Explorer inside a nested route that mirrors the real app structure:
 * the inner Route provides :fileId when navigated to the file path,
 * so that useParams() inside Explorer returns fileId for selection sync.
 */
const renderWithNavigation = (children?: React.ReactNode, initialPath = '/workspace') =>
  render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route
          path="/workspace"
          element={withFiles(
            <>
              <ExplorerUnderTest />
              {children}
              <Outlet />
            </>,
          )}
        >
          <Route index element={null} />
          <Route path="file/*" element={<OpenFileFollower />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

describe('filterFiles', () => {
  it('returns the original array when the search text is empty', () => {
    expect(filterFiles(TREE, '')).toBe(TREE);
  });

  it('returns only nodes whose name contains the search text, without regard to case', () => {
    const result = filterFiles(TREE, 'MAIN');
    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('integrations');
    expect(result[0].children?.map((c) => c.id)).toEqual(['main-flow']);
  });

  it('excludes non-matching siblings when a child matches', () => {
    const result = filterFiles(TREE, 'rest-api');
    const routes = result[0].children?.find((c) => c.path === 'integrations/routes');
    expect(routes?.children?.map((c) => c.id)).toEqual(['rest-api']);
  });

  it('returns a folder with all its children when the folder name matches', () => {
    const result = filterFiles(TREE, 'resources');
    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('resources');
    // All original children are kept so the user can browse folder contents
    expect(result[0].children).toHaveLength(3); // schema, mapping, templates
  });

  it('recurses into 3-level deep folders', () => {
    const result = filterFiles(TREE, 'kafka');
    const async_ = result[0].children
      ?.find((c) => c.path === 'integrations/routes')
      ?.children?.find((c) => c.path === 'integrations/routes/async');
    expect(async_?.children?.map((c) => c.id)).toEqual(['kafka-consumer', 'kafka-producer']);
  });

  it('returns empty array when nothing matches', () => {
    expect(filterFiles(TREE, 'nonexistent-xyz')).toHaveLength(0);
  });

  it('does not mutate the original nodes', () => {
    const original = TREE[1]; // resources
    filterFiles(TREE, 'resources');
    expect(original.children).toHaveLength(3); // schema, mapping, templates
  });
});

describe('Explorer', () => {
  beforeEach(async () => {
    resetTestIndexedDB();
    await storeTestFiles();
  });

  it('shows a loading placeholder until the files are loaded', async () => {
    renderComponent();

    expect(screen.getByTestId('explorer-loading')).toBeInTheDocument();
    expect(await screen.findByTestId('explorer-folder-integrations')).toBeInTheDocument();
    expect(screen.queryByTestId('explorer-loading')).not.toBeInTheDocument();
  });

  it('shows an empty state when there are no files', async () => {
    resetTestIndexedDB();

    renderComponent();

    expect(await screen.findByTestId('explorer-empty')).toHaveTextContent('Create your first file…');
    expect(screen.getByRole('button', { name: 'Create your first file…' })).toBeInTheDocument();
    expect(screen.queryByRole('tree')).not.toBeInTheDocument();
  });

  it('shows an error when the files cannot be loaded', async () => {
    // Drops the connection that storing the test files opened
    resetTestIndexedDB();
    // @ts-expect-error simulating a browser without IndexedDB
    globalThis.indexedDB = undefined;

    renderComponent();

    expect(await screen.findByText('Could not load the files')).toBeInTheDocument();
    expect(screen.getByText(/browser storage may be blocked/)).toBeInTheDocument();
    expect(screen.queryByTestId('explorer-loading')).not.toBeInTheDocument();
  });

  it('loads the files again on retry', async () => {
    // Drops the connection that storing the test files opened
    resetTestIndexedDB();
    // @ts-expect-error simulating a browser without IndexedDB
    globalThis.indexedDB = undefined;
    const user = userEvent.setup();
    renderComponent();
    await screen.findByText('Could not load the files');

    resetTestIndexedDB();
    await storeTestFiles();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByTestId('explorer-folder-integrations')).toBeInTheDocument();
  });

  it('shows the nested folders of the stored paths', async () => {
    const user = userEvent.setup();
    renderComponent();

    for (const folderId of ['integrations', 'integrations/routes', 'integrations/routes/async']) {
      const folderNode = await screen.findByTestId(`explorer-folder-${folderId}`);
      await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
    }

    expect(screen.getByTestId(`explorer-file-${pathOf('kafka-consumer')}`)).toHaveTextContent(
      'kafka-consumer.camel.yaml',
    );
  });

  it.each(['order-test', 'timer-source'])('opens %s (non-camel.yaml canvas resource) on click', async (id) => {
    const LocationDisplay = () => <div data-testid="location">{useLocation().pathname}</div>;
    const user = userEvent.setup();
    renderWithNavigation(<LocationDisplay />);

    const folderNode = await screen.findByTestId('explorer-folder-integrations');
    await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
    await user.click(screen.getByTestId(`explorer-file-${pathOf(id)}`));

    expect(screen.getByTestId('location')).toHaveTextContent(fileUrl(pathOf(id)));
  });

  it.each(['orders-pipe', 'legacy-route'])(
    'opens %s (not a canvas resource) on click, in its text editor',
    async (id) => {
      const LocationDisplay = () => <div data-testid="location">{useLocation().pathname}</div>;
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);

      const folderNode = await screen.findByTestId('explorer-folder-integrations');
      await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
      await user.click(screen.getByTestId(`explorer-file-${pathOf(id)}`));

      expect(screen.getByTestId('location')).toHaveTextContent(fileUrl(pathOf(id)));
    },
  );

  it('renders the sidebar structure', async () => {
    renderComponent();
    expect(screen.getByTestId('explorer')).toBeInTheDocument();
    // There is no routes section above the Explorer: a file can hold dozens of routes
    expect(screen.queryByTestId('route-selector-area')).not.toBeInTheDocument();
    expect(await screen.findByTestId('explorer-folder-integrations')).toBeInTheDocument();
    expect(screen.getByTestId('explorer-folder-resources')).toBeInTheDocument();
  });

  it.each([
    ['the toolbar', 'Create a file'],
    ['the empty state', 'Create your first file…'],
  ])('opens the Create New File modal from %s and closes it on Cancel', async (_label, buttonName) => {
    resetTestIndexedDB();
    const user = userEvent.setup();
    renderComponent();
    await screen.findByTestId('explorer-empty');

    await user.click(screen.getByRole('button', { name: buttonName }));
    expect(screen.getByRole('heading', { name: 'Create new file' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('create-file-modal')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: buttonName })).toHaveFocus();
  });

  it('returns the focus to the toolbar button when the Create New File modal is closed with Escape', async () => {
    resetTestIndexedDB();
    const user = userEvent.setup();
    renderComponent();
    await screen.findByTestId('explorer-empty');

    screen.getByRole('button', { name: 'Create a file' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Create new file' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('create-file-modal')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create a file' })).toHaveFocus();
  });

  it('focuses the created file after a file is created from the empty state', async () => {
    resetTestIndexedDB();
    stubStarterTemplates();
    try {
      const user = userEvent.setup();
      renderWithNavigation();
      await screen.findByTestId('explorer-empty');

      await user.click(screen.getByRole('button', { name: 'Create your first file…' }));
      await user.click(screen.getByRole('radio', { name: /^Camel Route YAML/ }));
      await user.type(screen.getByLabelText('File name'), 'orders');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      const file = await screen.findByRole('treeitem', { name: /orders\.camel\.yaml/ });
      expect(screen.queryByRole('button', { name: 'Create your first file…' })).not.toBeInTheDocument();
      await waitFor(() => expect(file).toHaveFocus());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('focuses a file created in a nested folder through the dialog, with its folders unfolded', async () => {
    stubStarterTemplates();
    try {
      const user = userEvent.setup();
      renderWithNavigation();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'Create a file' }));
      await user.type(screen.getByLabelText('File name'), 'inbound');
      await user.type(screen.getByLabelText('Folder path (optional)'), 'orders/new');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      const file = await screen.findByTestId('explorer-file-orders/new/inbound.camel.yaml');
      await waitFor(() => expect(file).toHaveFocus());
      expect(screen.getByTestId('explorer-folder-orders')).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('explorer-folder-orders/new')).toHaveAttribute('aria-expanded', 'true');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('clears the search to focus a file created through the dialog that it would hide', async () => {
    stubStarterTemplates();
    try {
      const user = userEvent.setup();
      renderWithNavigation();
      await screen.findByTestId('explorer-folder-integrations');
      await user.type(screen.getByRole('searchbox'), 'main');

      await user.click(screen.getByRole('button', { name: 'Create a file' }));
      await user.type(screen.getByLabelText('File name'), 'inbound');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      const file = await screen.findByTestId('explorer-file-inbound.camel.yaml');
      await waitFor(() => expect(file).toHaveFocus());
      expect(screen.getByRole('searchbox')).toHaveValue('');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('unfolds the folders down to a file created in a nested folder through the dialog', async () => {
    stubStarterTemplates();
    try {
      const user = userEvent.setup();
      renderWithNavigation();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'Create a file' }));
      await user.click(screen.getByRole('radio', { name: /^Camel Route YAML/ }));
      await user.type(screen.getByLabelText('File name'), 'inbound');
      await user.type(screen.getByLabelText('Folder path (optional)'), 'orders/new');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      const file = await screen.findByTestId('explorer-file-orders/new/inbound.camel.yaml');
      await waitFor(() => expect(file).toHaveAttribute('aria-selected', 'true'));
      expect(screen.getByTestId('explorer-folder-orders')).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('explorer-folder-orders/new')).toHaveAttribute('aria-expanded', 'true');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders toolbar with Add button and Search, without Delete', () => {
    renderComponent();
    expect(screen.getByRole('button', { name: 'Create a file' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search files' })).toBeInTheDocument();
  });

  it('shows the Explorer heading in the toolbar row with the three buttons', () => {
    renderComponent();

    const heading = screen.getByRole('heading', { name: 'Explorer', level: 2 });
    const toolbar = heading.closest<HTMLElement>('.cs--explorer__toolbar')!;
    expect(toolbar).toBeInTheDocument();
    for (const name of ['Create a file', 'New file', 'New folder']) {
      expect(within(toolbar).getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('filters the tree and auto-expands matching folders on search', async () => {
    const user = userEvent.setup();
    renderComponent();
    await screen.findByTestId('explorer-folder-integrations');

    await user.type(screen.getByRole('searchbox'), 'main');

    expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`explorer-file-${pathOf('error-handler')}`)).not.toBeInTheDocument();
    expect(screen.getByTestId('explorer-folder-integrations')).toHaveAttribute('aria-expanded', 'true');
  });

  it('navigates to the integration route on file click and keeps the folder expanded', async () => {
    const LocationDisplay = () => <div data-testid="location">{useLocation().pathname}</div>;
    const user = userEvent.setup();
    renderWithNavigation(<LocationDisplay />);

    const folderNode = await screen.findByTestId('explorer-folder-integrations');
    await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
    expect(folderNode).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByText('main-flow.camel.yaml'));
    expect(screen.getByTestId('location')).toHaveTextContent(fileUrl(pathOf('main-flow')));
    expect(screen.getByTestId('explorer-folder-integrations')).toHaveAttribute('aria-expanded', 'true');
  });

  it('highlights the active integration derived from the URL', async () => {
    const user = userEvent.setup();
    renderWithNavigation();

    const folderNode = await screen.findByTestId('explorer-folder-integrations');
    await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);

    await user.click(screen.getByText('main-flow.camel.yaml'));
    expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByText('error-handler.camel.yaml'));
    expect(screen.getByTestId(`explorer-file-${pathOf('error-handler')}`)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveAttribute('aria-selected', 'false');
  });

  it('syncs selection with the URL on browser back/forward navigation', async () => {
    // NavCapture is rendered inside the shared router so navigate(-1) works in context.
    let navigateFn: ReturnType<typeof useNavigate> = () => {};
    const NavCapture = () => {
      const navigate = useNavigate();
      useEffect(() => {
        navigateFn = navigate;
      }, [navigate]);
      return null;
    };
    const user = userEvent.setup();
    renderWithNavigation(<NavCapture />);

    // Expand the Integrations folder and click main-flow
    const folderNode = await screen.findByTestId('explorer-folder-integrations');
    await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
    await user.click(screen.getByText('main-flow.camel.yaml'));
    expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveAttribute('aria-selected', 'true');

    // Navigate to error-handler — main-flow should deselect
    await user.click(screen.getByText('error-handler.camel.yaml'));
    expect(screen.getByTestId(`explorer-file-${pathOf('error-handler')}`)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveAttribute('aria-selected', 'false');

    // Go back — URL returns to main-flow; Explorer must follow
    act(() => {
      void navigateFn(-1);
    });
    expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId(`explorer-file-${pathOf('error-handler')}`)).toHaveAttribute('aria-selected', 'false');
  });

  it('makes the row focused last the one Tab comes back to', async () => {
    renderComponent();
    const folder = await screen.findByTestId('explorer-folder-resources');

    act(() => {
      folder.focus();
    });

    expect(screen.getAllByRole('treeitem').filter((row) => row.tabIndex === 0)).toEqual([folder]);
  });

  describe('opening files', () => {
    const LocationDisplay = () => <div data-testid="location">{useLocation().pathname}</div>;

    it('opens a file that is not a route when it is clicked, in its text editor', async () => {
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);

      const folderNode = await screen.findByTestId('explorer-folder-resources');
      await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
      await user.click(screen.getByTestId(`explorer-file-${pathOf('schema')}`));

      expect(screen.getByTestId('location')).toHaveTextContent(fileUrl(pathOf('schema')));
    });

    it.each([
      ['integrations', 'true'],
      ['integrations/routes', 'true'],
      ['integrations/routes/async', 'true'],
      ['resources', 'false'],
    ])('unfolds the folders down to a file opened by its URL: %s expanded=%s', async (folder, expanded) => {
      renderWithNavigation(undefined, fileUrl(pathOf('kafka-consumer')));

      expect(await screen.findByTestId(`explorer-folder-${folder}`)).toHaveAttribute('aria-expanded', expanded);
    });

    it('unfolds the folders down to a file opened from outside the tree', async () => {
      const OpenRestApi = () => {
        const navigate = useNavigate();
        return <button onClick={() => void navigate(fileUrl(pathOf('rest-api')))}>Open rest-api</button>;
      };
      const user = userEvent.setup();
      renderWithNavigation(<OpenRestApi />);
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'Open rest-api' }));

      expect(screen.getByTestId('explorer-folder-integrations')).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('explorer-folder-integrations/routes')).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId(`explorer-file-${pathOf('rest-api')}`)).toHaveAttribute('aria-selected', 'true');
    });

    it('keeps a folder of the open file collapsed once it is collapsed', async () => {
      const user = userEvent.setup();
      renderWithNavigation(undefined, fileUrl(pathOf('rest-api')));
      const routes = await screen.findByTestId('explorer-folder-integrations/routes');
      await waitFor(() => expect(routes).toHaveAttribute('aria-expanded', 'true'));

      await user.click(routes.querySelector('[data-testid^="explorer-toggle-"]')!);

      expect(routes).toHaveAttribute('aria-expanded', 'false');
    });

    it('keeps a folder of the open file collapsed after a search is cleared', async () => {
      const user = userEvent.setup();
      renderWithNavigation(undefined, fileUrl(pathOf('rest-api')));
      const routes = await screen.findByTestId('explorer-folder-integrations/routes');
      await waitFor(() => expect(routes).toHaveAttribute('aria-expanded', 'true'));
      await user.click(routes.querySelector('[data-testid^="explorer-toggle-"]')!);

      const search = screen.getByRole('searchbox', { name: 'Search files' });
      await user.type(search, 'x');
      await user.clear(search);

      expect(screen.getByTestId('explorer-folder-integrations/routes')).toHaveAttribute('aria-expanded', 'false');
    });
  });

  describe('resizing', () => {
    it('passes a press on the resize handle to onResizerMouseDown', () => {
      renderComponent();

      fireEvent.mouseDown(screen.getByRole('button', { name: 'Resize explorer panel' }), { clientX: 100 });

      expect(onResizerMouseDown).toHaveBeenCalledTimes(1);
      expect(onResizerMouseDown).toHaveBeenCalledWith(expect.objectContaining({ clientX: 100 }));
    });
  });

  describe('deleting', () => {
    const LocationDisplay = () => <div data-testid="location">{useLocation().pathname}</div>;

    /** Expands the folder unless it is expanded already, e.g. as the folder of the open file */
    const expandFolder = async (user: ReturnType<typeof userEvent.setup>, folderPath: string) => {
      const folderNode = await screen.findByTestId(`explorer-folder-${folderPath}`);
      if (folderNode.getAttribute('aria-expanded') === 'true') return;
      await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
    };

    it('keeps the row buttons out of the names of the tree items and the tab order', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');

      const file = screen.getByRole('treeitem', { name: 'main-flow.camel.yaml' });
      expect(file).toHaveAttribute('aria-keyshortcuts', 'F2 Delete Backspace');
      expect(screen.getByRole('treeitem', { name: /^integrations/ })).toHaveAttribute(
        'aria-keyshortcuts',
        'F2 Delete Backspace',
      );
      const deleteButton = screen.getByTestId(`explorer-delete-${pathOf('main-flow')}`);
      const renameButton = screen.getByTestId(`explorer-rename-${pathOf('main-flow')}`);
      expect(deleteButton.parentElement).toHaveAttribute('aria-hidden', 'true');
      expect(renameButton.parentElement).toBe(deleteButton.parentElement);
      expect(deleteButton).toHaveAttribute('tabindex', '-1');
      expect(renameButton).toHaveAttribute('tabindex', '-1');
      expect(deleteButton).toHaveAttribute('title', 'Delete file');
      expect(renameButton).toHaveAttribute('title', 'Rename file');
      expect(screen.getByTestId(`explorer-delete-integrations`)).toHaveAttribute('title', 'Delete folder');
      expect(screen.getByTestId(`explorer-rename-integrations`)).toHaveAttribute('title', 'Rename folder');
    });

    it('deletes a file after confirmation without opening it', async () => {
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);
      await expandFolder(user, 'integrations');

      await user.click(screen.getByTestId(`explorer-delete-${pathOf('main-flow')}`));

      expect(screen.getByTestId('location')).toHaveTextContent(/^\/workspace$/);
      expect(screen.getByRole('heading', { name: 'Delete file?' })).toBeInTheDocument();
      expect(screen.getByTestId('delete-confirm-modal')).toHaveTextContent(
        'Are you sure you want to delete integrations/main-flow.camel.yaml?',
      );

      await user.click(screen.getByRole('button', { name: 'Delete' }));

      await waitFor(() => {
        expect(screen.queryByTestId(`explorer-file-${pathOf('main-flow')}`)).not.toBeInTheDocument();
      });
      expect(screen.queryByTestId('delete-confirm-modal')).not.toBeInTheDocument();
      expect(await storedPaths()).not.toContain('integrations/main-flow.camel.yaml');
      expect(await storedPaths()).toHaveLength(TEST_FILES.length - 1);
    });

    it('deletes a folder with its subfolders after confirmation without collapsing it', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');
      const routes = await screen.findByTestId('explorer-folder-integrations/routes');
      await user.click(routes.querySelector('[data-testid^="explorer-toggle-"]')!);

      await user.click(screen.getByTestId(`explorer-delete-integrations/routes`));

      expect(routes).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('heading', { name: 'Delete folder?' })).toBeInTheDocument();
      expect(screen.getByTestId('delete-confirm-modal')).toHaveTextContent(
        'Are you sure you want to delete the folder integrations/routes and all its contents?',
      );

      await user.click(screen.getByRole('button', { name: 'Delete' }));

      await waitFor(() => {
        expect(screen.queryByTestId('explorer-folder-integrations/routes')).not.toBeInTheDocument();
      });
      const paths = await storedPaths();
      expect(paths.filter((path) => path.startsWith('integrations/routes/'))).toEqual([]);
      expect(paths).toHaveLength(TEST_FILES.length - 3);
      expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toBeInTheDocument();
    });

    it('starts a new folder collapsed that has the name of a deleted expanded folder', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');
      await expandFolder(user, 'integrations/routes');
      await user.click(screen.getByTestId(`explorer-delete-integrations/routes`));
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await waitFor(() => {
        expect(screen.queryByTestId('explorer-folder-integrations/routes')).not.toBeInTheDocument();
      });

      screen.getByTestId('explorer-folder-integrations').focus();
      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('routes{Enter}');

      expect(await screen.findByTestId('explorer-folder-integrations/routes')).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    });

    it('deletes every subfolder and file of a folder and nothing outside it', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');
      await expandFolder(user, 'integrations/routes');
      await expandFolder(user, 'integrations/routes/async');
      const inIntegrations = TEST_FILES.filter((file) => file.path.startsWith('integrations/'));
      const outside = TEST_FILES.filter((file) => !file.path.startsWith('integrations/'));
      // The folder holds files on three levels
      expect(inIntegrations.map((file) => file.path.split('/').length)).toEqual(expect.arrayContaining([2, 3, 4]));

      await user.click(screen.getByTestId(`explorer-delete-integrations`));
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      await waitFor(() => {
        expect(screen.queryByTestId('explorer-folder-integrations')).not.toBeInTheDocument();
      });
      for (const folder of ['integrations/routes', 'integrations/routes/async']) {
        expect(screen.queryByTestId(`explorer-folder-${folder}`)).not.toBeInTheDocument();
      }
      for (const file of inIntegrations) {
        expect(screen.queryByTestId(`explorer-file-${file.path}`)).not.toBeInTheDocument();
      }
      expect(await storedPaths()).toEqual(outside.map((file) => file.path).sort());
      // The stored folders too, or the empty ones would come back on a reload
      const folders = await storedFolders();
      expect(folders.filter((path) => path === 'integrations' || path.startsWith('integrations/'))).toEqual([]);
      expect(folders).toContain('resources');
      expect(screen.getByTestId('explorer-folder-resources')).toBeInTheDocument();
    });

    it('keeps the file on Cancel and focuses its tree item again', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');

      await user.click(screen.getByTestId(`explorer-delete-${pathOf('main-flow')}`));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByTestId('delete-confirm-modal')).not.toBeInTheDocument();
      expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveFocus();
      expect(await storedPaths()).toHaveLength(TEST_FILES.length);
    });

    it('asks to delete the focused file on Delete, not the folders around it', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');
      screen.getByTestId(`explorer-file-${pathOf('main-flow')}`).focus();

      await user.keyboard('{Delete}');

      expect(screen.getByRole('heading', { name: 'Delete file?' })).toBeInTheDocument();
      expect(screen.getByTestId('delete-confirm-modal')).toHaveTextContent('main-flow.camel.yaml');
    });

    it('asks to delete the focused folder on Delete', async () => {
      const user = userEvent.setup();
      renderComponent();
      (await screen.findByTestId('explorer-folder-resources')).focus();

      await user.keyboard('{Delete}');

      expect(screen.getByRole('heading', { name: 'Delete folder?' })).toBeInTheDocument();
    });

    // The key labelled "delete" on a Mac keyboard sends Backspace
    it('asks to delete the focused file on Backspace', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');
      screen.getByTestId(`explorer-file-${pathOf('main-flow')}`).focus();

      await user.keyboard('{Backspace}');

      expect(screen.getByRole('heading', { name: 'Delete file?' })).toBeInTheDocument();
      expect(screen.getByTestId('delete-confirm-modal')).toHaveTextContent('main-flow.camel.yaml');
    });

    it('ignores other keys', async () => {
      const user = userEvent.setup();
      renderComponent();
      (await screen.findByTestId('explorer-folder-resources')).focus();

      await user.keyboard('x');

      expect(screen.queryByTestId('delete-confirm-modal')).not.toBeInTheDocument();
    });

    it('focuses the first tree item once the focused item is deleted', async () => {
      const user = userEvent.setup();
      renderComponent();
      (await screen.findByTestId('explorer-folder-resources')).focus();

      await user.keyboard('{Delete}');
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      await waitFor(() => {
        expect(screen.getByTestId('explorer-folder-integrations')).toHaveFocus();
      });
    });

    it('keeps the folder and focuses it once its last file is deleted', async () => {
      resetTestIndexedDB();
      await storeTestFiles([TEST_FILES[0]]);
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');

      await user.click(screen.getByTestId(`explorer-delete-${pathOf('main-flow')}`));
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      await waitFor(() => {
        expect(screen.getByTestId('explorer-folder-integrations')).toHaveFocus();
      });
      expect(screen.queryByTestId('explorer-empty')).not.toBeInTheDocument();
    });

    it('shows the empty state and focuses the add button once the last folder is deleted', async () => {
      resetTestIndexedDB();
      await storeTestFiles([TEST_FILES[0]]);
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByTestId(`explorer-delete-integrations`));
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      await waitFor(() => {
        expect(screen.getByTestId('explorer-add')).toHaveFocus();
      });
      expect(screen.getByTestId('explorer-empty')).toBeInTheDocument();
    });

    it.each([
      ['the open file', '/workspace', pathOf('main-flow')],
      ['the folder of the open file', '/workspace', 'integrations'],
      ['another file', fileUrl(pathOf('main-flow')), pathOf('error-handler')],
      ['another folder', fileUrl(pathOf('main-flow')), 'resources'],
    ])('deleting %s leads to %s', async (_, location, nodeId) => {
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />, fileUrl(pathOf('main-flow')));
      await expandFolder(user, 'integrations');

      await user.click(screen.getByTestId(`explorer-delete-${nodeId}`));
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      // A wrong redirect has happened by the time the node is gone, so waiting for the location cannot pass too early
      await waitFor(() => {
        expect(screen.queryByTestId(`explorer-delete-${nodeId}`)).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(screen.getByTestId('location').textContent).toBe(location);
      });
    });

    it('shows the error in the modal and keeps the file when deleting fails', async () => {
      vi.spyOn(indexedDbFilesStorage, 'removeFile').mockRejectedValueOnce(new Error('The storage is blocked'));
      const user = userEvent.setup();
      renderComponent();
      await expandFolder(user, 'integrations');

      await user.click(screen.getByTestId(`explorer-delete-${pathOf('main-flow')}`));
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      expect(await screen.findByText('The storage is blocked')).toBeInTheDocument();
      expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toBeInTheDocument();
      expect(await storedPaths()).toHaveLength(TEST_FILES.length);
    });
  });

  describe('renaming', () => {
    const LocationDisplay = () => <div data-testid="location">{useLocation().pathname}</div>;

    /** Expands the integrations folder unless it is expanded already, e.g. as the folder of the open file */
    const expandIntegrations = async (user: ReturnType<typeof userEvent.setup>) => {
      const folderNode = await screen.findByTestId('explorer-folder-integrations');
      if (folderNode.getAttribute('aria-expanded') === 'true') return;
      await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
    };

    const startRenaming = async (user: ReturnType<typeof userEvent.setup>, id = 'main-flow') => {
      await user.click(screen.getByTestId(`explorer-rename-${pathOf(id)}`));
      return screen.getByRole('textbox', { name: 'Rename file' });
    };

    it('replaces the name with a focused field that selects the name before the extension', async () => {
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);
      await expandIntegrations(user);

      const input = await startRenaming(user);

      expect(input).toHaveValue('main-flow.camel.yaml');
      expect(input).toHaveFocus();
      expect((input as HTMLInputElement).selectionStart).toBe(0);
      expect((input as HTMLInputElement).selectionEnd).toBe('main-flow'.length);
      expect(screen.getByTestId('location').textContent).toBe('/workspace');
      expect(screen.queryByTestId(`explorer-delete-${pathOf('main-flow')}`)).not.toBeInTheDocument();
    });

    it('edits the name with Backspace and Delete instead of asking to delete the file', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      const input = await startRenaming(user);
      await user.keyboard('{Backspace}{Delete}');

      expect(input).toHaveValue('camel.yaml');
      expect(input).toHaveFocus();
      expect(screen.queryByTestId('delete-confirm-modal')).not.toBeInTheDocument();
    });

    it('starts renaming the focused file or folder on F2', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      screen.getByTestId(`explorer-file-${pathOf('main-flow')}`).focus();
      await user.keyboard('{F2}');
      expect(screen.getByRole('textbox', { name: 'Rename file' })).toHaveValue('main-flow.camel.yaml');
      await user.keyboard('{Escape}');

      screen.getByTestId('explorer-folder-resources').focus();
      await user.keyboard('{F2}');
      expect(screen.getByRole('textbox', { name: 'Rename folder' })).toHaveValue('resources');
    });

    describe('folders', () => {
      const renameFolder = async (user: ReturnType<typeof userEvent.setup>, folderPath: string, name: string) => {
        await user.click(screen.getByTestId(`explorer-rename-${folderPath}`));
        const input = screen.getByRole('textbox', { name: 'Rename folder' });
        await user.clear(input);
        await user.keyboard(`${name}{Enter}`);
      };

      it('renames a folder with the button, moves what it holds and focuses it again', async () => {
        const user = userEvent.setup();
        renderComponent();
        await screen.findByTestId('explorer-folder-resources');

        await user.click(screen.getByTestId(`explorer-rename-resources`));
        const input = screen.getByRole('textbox', { name: 'Rename folder' });
        expect(input).toHaveValue('resources');
        expect(input).toHaveFocus();
        await user.clear(input);
        await user.keyboard('assets{Enter}');

        await waitFor(async () => {
          await expectStoredAt('schema', 'assets/schema.xsd');
        });
        await expectStoredAt('order-template', 'assets/templates/order-template.json');
        await waitFor(() => {
          expect(screen.getByTestId('explorer-folder-assets')).toHaveFocus();
        });
        expect(screen.queryByTestId('explorer-folder-resources')).not.toBeInTheDocument();
      });

      it('keeps the open file open and a renamed folder expanded', async () => {
        const user = userEvent.setup();
        renderWithNavigation(<LocationDisplay />, fileUrl(pathOf('rest-api')));
        await expandIntegrations(user);
        const routes = screen.getByTestId('explorer-folder-integrations/routes');
        await user.click(routes.querySelector('[data-testid^="explorer-toggle-"]')!);

        await renameFolder(user, 'integrations/routes', 'api');

        await waitFor(() => {
          expect(screen.getByTestId('explorer-folder-integrations/api')).toHaveAttribute('aria-expanded', 'true');
        });
        // The URL follows the open file to its new path
        await waitFor(() => {
          expect(screen.getByTestId('location').textContent).toBe(fileUrl('integrations/api/rest-api.camel.yaml'));
        });
        expect(screen.getByTestId('explorer-file-integrations/api/rest-api.camel.yaml')).toHaveAttribute(
          'aria-selected',
          'true',
        );
      });

      it('shows an error for a name that is taken and keeps the field open on Enter', async () => {
        const user = userEvent.setup();
        renderComponent();
        await screen.findByTestId('explorer-folder-resources');

        await renameFolder(user, 'resources', 'integrations');

        expect(screen.getByText('A file or folder with that name already exists')).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Rename folder' })).toHaveFocus();
        await expectStoredAt('schema', 'resources/schema.xsd');
      });

      it('cancels on Escape and focuses the folder again', async () => {
        const user = userEvent.setup();
        renderComponent();
        await screen.findByTestId('explorer-folder-resources');

        await user.click(screen.getByTestId(`explorer-rename-resources`));
        await user.keyboard('x{Escape}');

        expect(screen.queryByRole('textbox', { name: 'Rename folder' })).not.toBeInTheDocument();
        expect(screen.getByTestId('explorer-folder-resources')).toHaveFocus();
      });
    });

    it('renames the file in its folder on Enter and focuses its tree item again', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      const input = await startRenaming(user);
      await user.keyboard('orders flow{Enter}');

      await waitFor(() => {
        expect(screen.queryByRole('textbox', { name: 'Rename file' })).not.toBeInTheDocument();
      });
      // A file's id is its path, so its tree item now has the new one
      expect(screen.getByTestId('explorer-file-integrations/orders flow.camel.yaml')).toHaveTextContent(
        'orders flow.camel.yaml',
      );
      expect(screen.getByTestId('explorer-file-integrations/orders flow.camel.yaml')).toHaveFocus();
      expect(await storedFiles()).toContainEqual({
        path: 'integrations/orders flow.camel.yaml',
        content: TEST_FILES[0].content,
      });
      expect(await storedPaths()).not.toContain(pathOf('main-flow'));
      expect(input).not.toBeInTheDocument();
    });

    it('finishes renaming when the folder of the file is collapsed while the name is stored', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);
      const field = await startRenaming(user);
      await user.clear(field);
      await user.type(field, 'orders.camel.yaml');

      // Clicking the chevron leaves the field, which stores the name, and collapses the folder at once
      await user.click(screen.getByTestId('explorer-toggle-integrations'));

      await waitFor(async () => {
        await expectStoredAt('main-flow', 'integrations/orders.camel.yaml');
      });
      await expandIntegrations(user);
      expect(screen.queryByRole('textbox', { name: 'Rename file' })).not.toBeInTheDocument();
      expect(screen.getByTestId('explorer-file-integrations/orders.camel.yaml')).toBeInTheDocument();
    });

    it('keeps the renamed file open', async () => {
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />, fileUrl(pathOf('main-flow')));
      await expandIntegrations(user);

      await startRenaming(user);
      await user.keyboard('orders{Enter}');

      await waitFor(async () => {
        await expectStoredAt('main-flow', 'integrations/orders.camel.yaml');
      });
      // The URL follows the open file to its new path
      await waitFor(() => {
        expect(screen.getByTestId('location').textContent).toBe(fileUrl('integrations/orders.camel.yaml'));
      });
      expect(screen.getByTestId('explorer-file-integrations/orders.camel.yaml')).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    it('cancels on Escape and focuses the tree item again', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      await startRenaming(user);
      await user.keyboard('orders{Escape}');

      expect(screen.queryByRole('textbox', { name: 'Rename file' })).not.toBeInTheDocument();
      expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveTextContent('main-flow.camel.yaml');
      expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveFocus();
      await expectStoredAt('main-flow', TEST_FILES[0].path);
    });

    it('renames when the field loses the focus and leaves the focus where it went', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      await startRenaming(user);
      await user.keyboard('orders');
      await user.click(screen.getByRole('searchbox'));

      await waitFor(async () => {
        await expectStoredAt('main-flow', 'integrations/orders.camel.yaml');
      });
      // The field closes once the store resolves, shortly after the path is stored
      await waitFor(() => {
        expect(screen.queryByRole('textbox', { name: 'Rename file' })).not.toBeInTheDocument();
      });
      expect(screen.getByRole('searchbox')).toHaveFocus();
    });

    it.each([
      ['a taken name', 'error-handler', 'A file or folder with that name already exists'],
      ['the name of a folder', '{Clear}routes', 'A file or folder with that name already exists'],
      ['the name of an empty folder', '{Clear}empty', 'A file or folder with that name already exists'],
      ['an empty name', '{Backspace}', 'Enter a file name'],
      ['a name with a slash', 'routes/orders', 'A file name cannot contain / or \\'],
    ])('shows an error for %s and keeps the field open on Enter', async (_, typed, error) => {
      await indexedDbFilesStorage.createFolder('integrations/empty');
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      const input = await startRenaming(user);
      if (typed === '{Backspace}') await user.clear(input);
      else if (typed.startsWith('{Clear}')) {
        await user.clear(input);
        await user.keyboard(typed.slice('{Clear}'.length));
      } else await user.keyboard(typed);
      await user.keyboard('{Enter}');

      expect(screen.getByText(error)).toBeInTheDocument();
      expect(input).toHaveAttribute('data-invalid', 'true');
      expect(input).toHaveFocus();
      await expectStoredAt('main-flow', TEST_FILES[0].path);
    });

    it('cancels when the field loses the focus with a name that cannot be used', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      await startRenaming(user);
      await user.keyboard('error-handler');
      await user.click(screen.getByRole('searchbox'));

      expect(screen.queryByRole('textbox', { name: 'Rename file' })).not.toBeInTheDocument();
      expect(screen.getByTestId(`explorer-file-${pathOf('main-flow')}`)).toHaveTextContent('main-flow.camel.yaml');
      await expectStoredAt('main-flow', TEST_FILES[0].path);
    });

    it('closes without writing when the name is unchanged', async () => {
      const rename = vi.spyOn(indexedDbFilesStorage, 'moveFile');
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      await startRenaming(user);
      await user.keyboard('{Enter}');

      expect(screen.queryByRole('textbox', { name: 'Rename file' })).not.toBeInTheDocument();
      expect(rename).not.toHaveBeenCalled();
    });

    it('shows the error and keeps the field open when the store fails', async () => {
      vi.spyOn(indexedDbFilesStorage, 'moveFile').mockRejectedValueOnce(new Error('The storage is blocked'));
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      const input = await startRenaming(user);
      await user.keyboard('orders{Enter}');

      expect(await screen.findByText('The storage is blocked')).toBeInTheDocument();
      expect(input).toBeInTheDocument();

      await user.keyboard('-flow');
      expect(screen.queryByText('The storage is blocked')).not.toBeInTheDocument();
    });

    it('keeps the field of another file open when the previous rename finishes after it opened', async () => {
      let finishStoring!: () => void;
      const storing = new Promise<void>((resolve) => {
        finishStoring = resolve;
      });
      const moveFile = indexedDbFilesStorage.moveFile.bind(indexedDbFilesStorage);
      vi.spyOn(indexedDbFilesStorage, 'moveFile').mockImplementationOnce(async (...args) => {
        await storing;
        return moveFile(...args);
      });
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      await startRenaming(user);
      await user.keyboard('orders');
      // Clicking the rename button of another file moves the focus away first, which renames the first file
      const other = await startRenaming(user, 'error-handler');
      expect(other).toHaveValue('error-handler.camel.yaml');

      await act(async () => {
        finishStoring();
        await storing;
      });

      await waitFor(async () => {
        await expectStoredAt('main-flow', 'integrations/orders.camel.yaml');
      });
      expect(screen.getByRole('textbox', { name: 'Rename file' })).toBe(other);
      expect(other).toHaveFocus();
    });

    it('does not rename on Enter or cancel on Escape while an IME composition is active', async () => {
      const user = userEvent.setup();
      renderComponent();
      await expandIntegrations(user);

      const input = await startRenaming(user);
      await user.keyboard('ちゅうもん');
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
      fireEvent.keyDown(input, { key: 'Escape', isComposing: true });

      expect(input).toBeInTheDocument();
      expect(input).toHaveFocus();
      await expectStoredAt('main-flow', TEST_FILES[0].path);

      await user.keyboard('{Enter}');
      await waitFor(async () => {
        await expectStoredAt('main-flow', 'integrations/ちゅうもん.camel.yaml');
      });
    });

    it('keeps the keys and clicks in the field away from the tree', async () => {
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);
      await expandIntegrations(user);

      const input = await startRenaming(user);
      await user.click(input);
      await user.keyboard('{Home}{ArrowRight}{ArrowLeft} x {Delete}');

      expect(input).toHaveValue(' x ain-flow.camel.yaml');
      expect(input).toHaveFocus();
      expect(screen.queryByTestId('delete-confirm-modal')).not.toBeInTheDocument();
      expect(screen.getByTestId('location').textContent).toBe('/workspace');
      expect(screen.getByTestId('explorer-folder-integrations')).toHaveAttribute('aria-expanded', 'true');
    });
  });

  describe('with more rows than fit in view', () => {
    /** 30 folders, each with a file, and two files at the root after them */
    const LONG_PROJECT = [
      ...Array.from({ length: 30 }, (_, index) => ({
        path: `folder-${String(index).padStart(2, '0')}/notes.txt`,
        content: '',
      })),
      { path: 'aaa.txt', content: '' },
      { path: 'bbb.txt', content: '' },
    ];

    /** Scrolls the tree as the mouse wheel does; jsdom has no layout, so the scroll position is set by hand */
    const scrollTreeTo = (scroller: HTMLElement, scrollTop: number) => {
      act(() => {
        Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: scrollTop });
        fireEvent.scroll(scroller);
      });
    };

    /** The Explorer with room for three rows of 32px only */
    const renderLongExplorer = async () => {
      resetTestIndexedDB();
      await storeTestFiles(LONG_PROJECT);
      renderComponent(96);
      await screen.findByTestId('explorer-folder-folder-00');
    };

    it('opens the name field of a new file in view when its place is out of view', async () => {
      const user = userEvent.setup();
      await renderLongExplorer();
      // The new file goes to the root, after the 30 folders
      expect(screen.queryByTestId('explorer-file-aaa.txt')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'New file' }));

      await waitFor(() => {
        expect(screen.getByTestId('explorer-new-input')).toHaveFocus();
      });
    });

    it('keeps the focus on a renamed folder that moves out of view', async () => {
      const user = userEvent.setup();
      await renderLongExplorer();
      act(() => {
        screen.getByTestId('explorer-folder-folder-00').focus();
      });
      // One key at a time: End scrolls first, and its row is focused once it is rendered
      for (const [key, focused] of [
        ['{End}', 'explorer-file-bbb.txt'],
        ['{ArrowUp}', 'explorer-file-aaa.txt'],
        ['{ArrowUp}', 'explorer-folder-folder-29'],
      ]) {
        await user.keyboard(key);
        await waitFor(() => {
          expect(screen.getByTestId(focused)).toHaveFocus();
        });
      }
      // The top of the tree is out of the rendered range now
      expect(screen.queryByTestId('explorer-folder-folder-00')).not.toBeInTheDocument();

      // The new name sorts the folder to the top
      await user.keyboard('{F2}{Control>}a{/Control}a-folder{Enter}');

      await waitFor(() => {
        expect(screen.getByTestId('explorer-folder-a-folder')).toHaveFocus();
      });
    });

    it('keeps the typed name of a rename field that is scrolled out of view and back', async () => {
      const user = userEvent.setup();
      await renderLongExplorer();
      act(() => {
        screen.getByTestId('explorer-folder-folder-00').focus();
      });
      await user.keyboard('{F2}{Control>}a{/Control}typed-name');
      const scroller = screen.getByTestId('virtuoso-scroller');

      scrollTreeTo(scroller, 800);
      await waitFor(() => {
        expect(screen.queryByTestId('explorer-rename-input')).not.toBeInTheDocument();
      });
      scrollTreeTo(scroller, 0);

      expect(await screen.findByTestId('explorer-rename-input')).toHaveValue('typed-name');
    });
  });

  describe('creating inline', () => {
    const LocationDisplay = () => <div data-testid="location">{useLocation().pathname}</div>;

    /** Serves the catalog index, the templates manifest and a Camel route, a Kamelet and a Citrus test template */
    const serveCatalog = (template: Response | undefined = new Response('- route:\n    id: route-__KAOTO_ID__\n')) => {
      vi.stubGlobal(
        'fetch',
        vi.fn((url: URL) => {
          const { pathname } = url;
          if (pathname === '/camel-catalog/index.json') {
            return Promise.resolve(
              new Response(JSON.stringify({ starterTemplates: 'starter-templates/index-1.json' })),
            );
          }
          if (pathname === '/camel-catalog/starter-templates/index-1.json') {
            const catalogs = {
              'camel-route-yaml': { file: 'camel-route-yaml-hash.yaml' },
              'kamelet-source-yaml': { file: 'kamelet-source-yaml-hash.yaml' },
              'citrus-yaml': { file: 'citrus-yaml-hash.yaml' },
            };
            return Promise.resolve(new Response(JSON.stringify({ catalogs })));
          }
          if (pathname.endsWith('/camel-route-yaml-hash.yaml') && template) return Promise.resolve(template);
          if (pathname.endsWith('/kamelet-source-yaml-hash.yaml')) {
            return Promise.resolve(new Response('kind: Kamelet\nmetadata:\n  name: kamelet-source-__KAOTO_ID__\n'));
          }
          if (pathname.endsWith('/citrus-yaml-hash.yaml')) {
            return Promise.resolve(new Response('name: myTest.citrus\n'));
          }
          return Promise.resolve(new Response(null, { status: 404 }));
        }),
      );
    };

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const nameInput = () => screen.getByTestId('explorer-new-input');

    it('shows New file and New folder buttons in the toolbar', async () => {
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      expect(screen.getByRole('button', { name: 'New file' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'New folder' })).toBeInTheDocument();
    });

    it('creates an empty file at the root with one click, a name and Enter', async () => {
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New file' }));
      expect(nameInput()).toHaveFocus();
      expect(nameInput()).toHaveValue('');
      expect(nameInput()).not.toHaveAttribute('data-invalid');
      await user.keyboard('notes.txt{Enter}');

      await waitFor(async () => {
        expect(await storedPaths()).toContain('notes.txt');
      });
      const created = (await storedFiles()).find(({ path }) => path === 'notes.txt')!;
      expect(created.content).toBe('');
      expect(screen.queryByTestId('explorer-new-input')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByTestId(`explorer-file-${created.path}`)).toHaveFocus();
      });
      // Every file opens, a document in the text editor
      await waitFor(() => {
        expect(screen.getByTestId('location').textContent).toBe(fileUrl(created.path));
      });
    });

    it('creates a folder that stays after a reload, even while it is empty', async () => {
      const user = userEvent.setup();
      const { unmount } = renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('schemas{Enter}');

      await waitFor(async () => {
        expect(await storedFolders()).toContain('schemas');
      });
      await waitFor(() => {
        expect(screen.getByTestId('explorer-folder-schemas')).toHaveFocus();
      });

      unmount();
      renderComponent();
      expect(await screen.findByTestId('explorer-folder-schemas')).toBeInTheDocument();
    });

    it('keeps the next new folder field open when the previous one is stored after it opened', async () => {
      let finishStoring!: () => void;
      const storing = new Promise<void>((resolve) => {
        finishStoring = resolve;
      });
      const createFolder = indexedDbFilesStorage.createFolder.bind(indexedDbFilesStorage);
      vi.spyOn(indexedDbFilesStorage, 'createFolder').mockImplementationOnce(async (...args) => {
        await storing;
        return createFolder(...args);
      });
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('schemas{Enter}');
      // The next field takes the place of the first one while its folder is still being stored
      await user.click(screen.getByRole('button', { name: 'New folder' }));
      const next = nameInput();
      await act(async () => {
        finishStoring();
        await storing;
      });

      await waitFor(async () => {
        expect(await storedFolders()).toContain('schemas');
      });
      expect(nameInput()).toBe(next);
    });

    it('keeps a later new folder field open when an earlier one is stored after two more fields opened', async () => {
      let finishStoring!: () => void;
      const storing = new Promise<void>((resolve) => {
        finishStoring = resolve;
      });
      const createFolder = indexedDbFilesStorage.createFolder.bind(indexedDbFilesStorage);
      vi.spyOn(indexedDbFilesStorage, 'createFolder').mockImplementationOnce(async (...args) => {
        await storing;
        return createFolder(...args);
      });
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      // The first folder is still being stored while a second one is created and a third one is started
      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('schemas{Enter}');
      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('maps{Enter}');
      await waitFor(async () => {
        expect(await storedFolders()).toContain('maps');
      });
      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('drafts');
      await act(async () => {
        finishStoring();
        await storing;
      });

      await waitFor(async () => {
        expect(await storedFolders()).toContain('schemas');
      });
      expect(nameInput()).toHaveValue('drafts');
    });

    it('still opens a new file when its folder is collapsed while the file is stored', async () => {
      serveCatalog();
      const serveFile = vi.mocked(fetch).getMockImplementation()!;
      let deliverTemplate!: () => void;
      const templateHeldBack = new Promise<void>((resolve) => {
        deliverTemplate = resolve;
      });
      vi.mocked(fetch).mockImplementation(async (url) => {
        if (String(url).endsWith('/camel-route-yaml-hash.yaml')) await templateHeldBack;
        return serveFile(url);
      });
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);
      const folder = await screen.findByTestId('explorer-folder-resources');
      act(() => {
        folder.focus();
      });
      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('orders.camel.yaml');

      // Clicking the chevron leaves the field, which stores the name, and collapses the folder at once
      await user.click(screen.getByTestId('explorer-toggle-resources'));
      deliverTemplate();

      await waitFor(() => {
        expect(screen.getByTestId('location').textContent).toBe(fileUrl('resources/orders.camel.yaml'));
      });
      await user.click(screen.getByTestId('explorer-toggle-resources'));
      expect(screen.queryByTestId('explorer-new-entry')).not.toBeInTheDocument();
    });

    it('creates the entry in the focused folder and expands it', async () => {
      const user = userEvent.setup();
      renderComponent();
      const folder = await screen.findByTestId('explorer-folder-resources');
      folder.focus();

      await user.click(screen.getByRole('button', { name: 'New folder' }));

      expect(folder).toHaveAttribute('aria-expanded', 'true');
      // The rows are flat: the name field is the first row in the folder, one level deeper
      const newEntryRow = screen.getByTestId('explorer-new-entry');
      const treeItems = screen.getAllByRole('treeitem');
      expect(treeItems.indexOf(newEntryRow)).toBe(treeItems.indexOf(folder) + 1);
      expect(newEntryRow).toHaveAttribute('aria-level', String(Number(folder.getAttribute('aria-level')) + 1));
      expect(newEntryRow).toContainElement(nameInput());
      await user.keyboard('xslt{Enter}');
      await waitFor(async () => {
        expect(await storedFolders()).toContain('resources/xslt');
      });
    });

    it('creates the entry in the folder of the focused file', async () => {
      const user = userEvent.setup();
      renderComponent();
      const folderNode = await screen.findByTestId('explorer-folder-integrations');
      await user.click(folderNode.querySelector('[data-testid^="explorer-toggle-"]')!);
      screen.getByTestId(`explorer-file-${pathOf('main-flow')}`).focus();

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('readme.md{Enter}');

      await waitFor(async () => {
        expect(await storedPaths()).toContain('integrations/readme.md');
      });
    });

    it('creates the entry in the folder of the open file when no tree item had the focus', async () => {
      const user = userEvent.setup();
      renderWithNavigation(undefined, fileUrl(pathOf('rest-api')));
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('notes.txt{Enter}');

      await waitFor(async () => {
        expect(await storedPaths()).toContain('integrations/routes/notes.txt');
      });
    });

    it('forgets the focused folder once another file opens, also after coming back to the first one', async () => {
      const OpenFileButtons = () => {
        const navigate = useNavigate();
        return (
          <>
            <button onClick={() => void navigate(fileUrl(pathOf('main-flow')))}>Open main-flow</button>
            <button onClick={() => void navigate(fileUrl(pathOf('rest-api')))}>Open rest-api</button>
          </>
        );
      };
      const user = userEvent.setup();
      renderWithNavigation(<OpenFileButtons />, fileUrl(pathOf('rest-api')));
      (await screen.findByTestId('explorer-folder-resources')).focus();
      await user.click(screen.getByRole('button', { name: 'Open main-flow' }));
      await user.click(screen.getByRole('button', { name: 'Open rest-api' }));

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('notes.txt{Enter}');

      await waitFor(async () => {
        expect(await storedPaths()).toContain('integrations/routes/notes.txt');
      });
      expect(await storedPaths()).not.toContain('resources/notes.txt');
    });

    it('starts a known file type from its template and opens it', async () => {
      serveCatalog();
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('orders.camel.yaml{Enter}');

      await waitFor(async () => {
        expect(await storedPaths()).toContain('orders.camel.yaml');
      });
      const created = (await storedFiles()).find(({ path }) => path === 'orders.camel.yaml')!;
      expect(created.content).toMatch(/^- route:\n {4}id: route-\d+\n$/);
      await waitFor(() => {
        expect(screen.getByTestId('location').textContent).toBe(fileUrl(created.path));
      });
    });

    it.each([
      ['orders.camel.yml', /^- route:\n {4}id: route-\d+\n$/],
      ['orders.kamelet.yml', /^kind: Kamelet\nmetadata:\n {2}name: orders\n$/],
      ['orders.citrus.yml', /^name: myTest\.citrus\n$/],
      ['orders.citrus.xml', /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<test [^>]*name="test-\d{4}">/],
    ])('starts %s from its template and opens it', async (fileName, expectedContent) => {
      serveCatalog();
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard(`${fileName}{Enter}`);

      await waitFor(async () => {
        expect(await storedPaths()).toContain(fileName);
      });
      const created = (await storedFiles()).find(({ path }) => path === fileName)!;
      expect(created.content).toMatch(expectedContent);
      await waitFor(() => {
        expect(screen.getByTestId('location').textContent).toBe(fileUrl(created.path));
      });
    });

    it('keeps the field open with the error when the template cannot be loaded', async () => {
      serveCatalog(new Response(null, { status: 500 }));
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('orders.camel.yaml{Enter}');

      expect(await screen.findByText(/Could not load/)).toBeInTheDocument();
      expect(nameInput()).toHaveFocus();
      expect(await storedPaths()).not.toContain('orders.camel.yaml');
    });

    it.each([
      ['New file', 'a taken file name', 'integrations', 'A file or folder with that name already exists'],
      ['New folder', 'the name of a file', 'main-flow.camel.yaml', 'A file or folder with that name already exists'],
      ['New file', 'a name with a slash', 'a/b.txt', 'A file name cannot contain / or \\'],
      ['New folder', 'an empty name', '', 'Enter a folder name'],
    ])('%s shows an error for %s and keeps the field open on Enter', async (button, _, typed, error) => {
      const user = userEvent.setup();
      renderComponent();
      const folderNode = await screen.findByTestId('explorer-folder-integrations');
      if (typed === 'main-flow.camel.yaml') folderNode.focus();

      await user.click(screen.getByRole('button', { name: button }));
      if (typed) await user.keyboard(typed);
      await user.keyboard('{Enter}');

      expect(screen.getByText(error)).toBeInTheDocument();
      expect(nameInput()).toHaveFocus();
    });

    it('keeps creating a file when Escape is pressed while its template loads', async () => {
      let sendTemplate: (template: Response) => void = () => undefined;
      serveCatalog(undefined);
      const servedFetch = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((url) =>
        String(url).endsWith('/camel-route-yaml-hash.yaml')
          ? new Promise<Response>((resolve) => {
              sendTemplate = resolve;
            })
          : servedFetch(url),
      );
      const user = userEvent.setup();
      renderWithNavigation(<LocationDisplay />);
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('orders.camel.yaml{Enter}');
      await user.keyboard('{Escape}');
      expect(nameInput()).toBeInTheDocument();
      sendTemplate(new Response('- route:\n    id: route-__KAOTO_ID__\n'));

      await waitFor(() => {
        expect(screen.getByTestId('location').textContent).toMatch(/^\/workspace\/file\//);
      });
      expect(await storedPaths()).toContain('orders.camel.yaml');
    });

    it('creates the entry in the folder of a file opened outside the tree after a folder had the focus', async () => {
      const OpenRestApi = () => {
        const navigate = useNavigate();
        return (
          <button type="button" onClick={() => void navigate(fileUrl(pathOf('rest-api')))}>
            open rest-api
          </button>
        );
      };
      const user = userEvent.setup();
      renderWithNavigation(<OpenRestApi />);
      (await screen.findByTestId('explorer-folder-resources')).focus();

      await user.click(screen.getByRole('button', { name: 'open rest-api' }));
      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('notes.txt{Enter}');

      await waitFor(async () => {
        expect(await storedPaths()).toContain('integrations/routes/notes.txt');
      });
    });

    it('creates a top-level folder after a click on the free space of the tree, also right after creating a folder', async () => {
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');
      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('routes{Enter}');
      await waitFor(() => {
        expect(screen.getByTestId('explorer-folder-routes')).toHaveFocus();
      });

      await user.click(screen.getByTestId('explorer-tree'));
      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('other{Enter}');

      await waitFor(async () => {
        expect(await storedFolders()).toContain('other');
      });
      expect(await storedFolders()).not.toContain('routes/other');
    });

    it('creates a top-level file after a click on the free space of the tree while a file in a folder is open', async () => {
      const user = userEvent.setup();
      renderWithNavigation(undefined, fileUrl(pathOf('rest-api')));
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByTestId('explorer-tree'));
      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('notes.txt{Enter}');

      await waitFor(async () => {
        expect(await storedPaths()).toContain('notes.txt');
      });
    });

    it('creates the entry when the field loses the focus with a name that can be used', async () => {
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('schemas');
      await user.click(screen.getByRole('searchbox'));

      expect(await screen.findByTestId('explorer-folder-schemas')).toBeInTheDocument();
      // Leaving the field keeps the focus where the user put it
      expect(screen.getByRole('searchbox')).toHaveFocus();
    });

    it('creates the entry in the folder that had the focus, also after it was renamed', async () => {
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-resources');
      // Renaming by leaving the field keeps the folder as the target of a new entry, and the target follows the new name
      await user.click(screen.getByTestId(`explorer-rename-resources`));
      await user.clear(screen.getByRole('textbox', { name: 'Rename folder' }));
      await user.keyboard('assets');
      await user.click(screen.getByRole('searchbox'));
      await screen.findByTestId('explorer-folder-assets');

      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('schemas{Enter}');

      await waitFor(async () => {
        expect(await storedFolders()).toContain('assets/schemas');
      });
    });

    it('cancels on Escape and gives the focus back to the button', async () => {
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('draft{Escape}');

      expect(screen.queryByTestId('explorer-new-input')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'New folder' })).toHaveFocus();
      expect(await storedFolders()).not.toContain('draft');
    });

    it('cancels when the field loses the focus while it is empty', async () => {
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.click(screen.getByRole('searchbox'));

      expect(screen.queryByTestId('explorer-new-input')).not.toBeInTheDocument();
      expect(await storedPaths()).toHaveLength(TEST_FILES.length);
    });

    it('clears the search so that the new entry shows', async () => {
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-folder-integrations');
      await user.type(screen.getByRole('searchbox'), 'kafka');

      await user.click(screen.getByRole('button', { name: 'New file' }));

      expect(screen.getByRole('searchbox')).toHaveValue('');
      expect(nameInput()).toBeVisible();
    });

    it('creates a folder in an empty workspace', async () => {
      resetTestIndexedDB();
      const user = userEvent.setup();
      renderComponent();
      await screen.findByTestId('explorer-empty');

      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.keyboard('routes{Enter}');

      expect(await screen.findByTestId('explorer-folder-routes')).toBeInTheDocument();
      expect(screen.queryByTestId('explorer-empty')).not.toBeInTheDocument();
    });

    it('edits the name with Backspace and Delete instead of asking to delete a tree item', async () => {
      const user = userEvent.setup();
      renderComponent();
      (await screen.findByTestId('explorer-folder-resources')).focus();

      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.keyboard('ab{Backspace}{ArrowLeft}{Delete}');

      expect(nameInput()).toHaveValue('');
      expect(screen.queryByTestId('delete-confirm-modal')).not.toBeInTheDocument();
    });
  });
});
