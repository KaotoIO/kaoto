import { act, renderHook, waitFor } from '@testing-library/react';
import { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { useExplorerUiStore } from '../store/explorer/explorer-ui.store';
import { FilesUiStoreProvider } from '../store/files/FilesUiStoreProvider';
import { useFilesUiStoreApi } from '../store/files/use-files-ui-store';
import { InMemoryStorage } from '../stubs/in-memory-storage';
import { useFolderActions } from './useFolderActions';

const renderFolderActions = async () => {
  const storage = new InMemoryStorage([
    { kind: 'file', path: 'routes/orders/a.yaml', content: '' },
    { kind: 'file', path: 'other.yaml', content: '' },
  ]);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <FilesUiStoreProvider storage={storage}>{children}</FilesUiStoreProvider>
  );
  const { result } = renderHook(() => ({ actions: useFolderActions(), store: useFilesUiStoreApi() }), { wrapper });
  await waitFor(() => {
    expect(result.current.store.getState().status).toBe('ready');
  });
  const { actions, store } = result.current;
  const keyOf = (path: string) => store.getState().entries.find((entry) => entry.path === path)!.key;
  const paths = () => store.getState().entries.map((entry) => entry.path);
  return { actions, keyOf, paths };
};

describe('useFolderActions', () => {
  it('moves a folder and keeps it and its folders expanded under the new path', async () => {
    const { actions, keyOf, paths } = await renderFolderActions();
    useExplorerUiStore.getState().expandFolderAndParents('routes/orders');

    await act(() => actions.moveFolder(keyOf('routes'), 'routes', 'flows'));

    expect(paths()).toContain('flows/orders/a.yaml');
    expect(useExplorerUiStore.getState().expandedFolders).toEqual({ flows: true, 'flows/orders': true });
  });

  it('removes a folder and forgets it and its folders', async () => {
    const { actions, keyOf, paths } = await renderFolderActions();
    useExplorerUiStore.getState().expandFolderAndParents('routes/orders');

    await act(() => actions.removeFolder(keyOf('routes'), 'routes'));

    expect(paths()).toEqual(['other.yaml']);
    expect(useExplorerUiStore.getState().expandedFolders).toEqual({});
  });
});
