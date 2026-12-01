import { act, renderHook, waitFor } from '@testing-library/react';
import { PropsWithChildren } from 'react';
import { describe, expect, it } from 'vitest';

import { ExplorerRow } from '../components/Explorer/visible-rows';
import { useExplorerUiStore } from '../store/explorer/explorer-ui.store';
import { FilesUiStoreProvider } from '../store/files/FilesUiStoreProvider';
import { InMemoryStorage } from '../stubs/in-memory-storage';
import { useVisibleRows } from './useVisibleRows';

/** A project with one top-level file and one file in a folder */
const projectWrapper = () => {
  const storage = new InMemoryStorage([
    { kind: 'file', path: 'routes/orders.camel.yaml', content: '' },
    { kind: 'file', path: 'top.camel.yaml', content: '' },
  ]);
  return ({ children }: PropsWithChildren) => <FilesUiStoreProvider storage={storage}>{children}</FilesUiStoreProvider>;
};

const useRows = () => ({ rows: useVisibleRows() });

const pathsOf = (rows: ExplorerRow[]) => rows.map((row) => (row.kind === 'new-entry' ? '(new)' : row.node.path));

/** Renders the hook in a loaded project */
const renderLoaded = async () => {
  const rendered = renderHook(useRows, { wrapper: projectWrapper() });
  await waitFor(() => {
    expect(rendered.result.current.rows).not.toHaveLength(0);
  });
  return rendered;
};

describe('useVisibleRows', () => {
  it('shows the top-level entries while nothing is expanded', async () => {
    const { result } = await renderLoaded();

    expect(pathsOf(result.current.rows)).toEqual(['routes', 'top.camel.yaml']);
  });

  it('shows the children of a folder once the store expands it', async () => {
    const { result } = await renderLoaded();

    act(() => {
      useExplorerUiStore.getState().setFolderExpanded('routes', true);
    });

    expect(pathsOf(result.current.rows)).toEqual(['routes', 'routes/orders.camel.yaml', 'top.camel.yaml']);
  });

  it('filters by the search text without regard to case', async () => {
    const { result } = await renderLoaded();

    act(() => {
      useExplorerUiStore.getState().setSearchText('ORDERS');
    });

    expect(pathsOf(result.current.rows)).toEqual(['routes', 'routes/orders.camel.yaml']);
  });

  it('shows the name field of a new entry once the store starts creating', async () => {
    const { result } = await renderLoaded();

    act(() => {
      useExplorerUiStore.getState().startCreate('file', 'routes');
    });

    expect(pathsOf(result.current.rows)).toEqual(['routes', '(new)', 'routes/orders.camel.yaml', 'top.camel.yaml']);
  });

  it('keeps the rows the same while nothing they depend on changes', async () => {
    const { result, rerender } = await renderLoaded();
    const rowsBefore = result.current.rows;

    rerender();

    expect(result.current.rows).toBe(rowsBefore);
  });
});
