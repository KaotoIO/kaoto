import { describe, expect, it } from 'vitest';

import { useExplorerUiStore } from './explorer-ui.store';

/** Folder paths around `routes`: one inside it and one that only starts with the same letters */
const AROUND_ROUTES = { routes: true, 'routes/orders': true, 'routes-old': true, other: false };

describe('useExplorerUiStore', () => {
  it('starts with no folder expanded and an empty search', () => {
    expect(useExplorerUiStore.getState()).toMatchObject({ expandedFolders: {}, searchText: '' });
  });

  it.each([[true], [false]])('sets a folder to expanded %s', (isExpanded) => {
    useExplorerUiStore.getState().setFolderExpanded('routes', isExpanded);

    expect(useExplorerUiStore.getState().expandedFolders).toEqual({ routes: isExpanded });
  });

  it('expands a folder and every folder above it and leaves the others as they are', () => {
    useExplorerUiStore.getState().setFolderExpanded('other', false);

    useExplorerUiStore.getState().expandFolderAndParents('routes/orders/v1');

    expect(useExplorerUiStore.getState().expandedFolders).toEqual({
      other: false,
      routes: true,
      'routes/orders': true,
      'routes/orders/v1': true,
    });
  });

  it('keeps the state when the root is to be expanded', () => {
    const before = useExplorerUiStore.getState().expandedFolders;

    useExplorerUiStore.getState().expandFolderAndParents('');

    expect(useExplorerUiStore.getState().expandedFolders).toBe(before);
  });

  it('keeps the state when the folder and its parents are expanded already', () => {
    useExplorerUiStore.setState({ expandedFolders: { routes: true, 'routes/orders': true } });
    const before = useExplorerUiStore.getState().expandedFolders;

    useExplorerUiStore.getState().expandFolderAndParents('routes/orders');

    expect(useExplorerUiStore.getState().expandedFolders).toBe(before);
  });

  it('moves a folder and the folders in it to the new path', () => {
    useExplorerUiStore.setState({ expandedFolders: AROUND_ROUTES });

    useExplorerUiStore.getState().moveFolderPaths('routes', 'flows');

    expect(useExplorerUiStore.getState().expandedFolders).toEqual({
      flows: true,
      'flows/orders': true,
      'routes-old': true,
      other: false,
    });
  });

  it('forgets a folder and the folders in it', () => {
    useExplorerUiStore.setState({ expandedFolders: AROUND_ROUTES });

    useExplorerUiStore.getState().forgetFolderPaths('routes');

    expect(useExplorerUiStore.getState().expandedFolders).toEqual({ 'routes-old': true, other: false });
  });

  it('keeps the search text as typed', () => {
    useExplorerUiStore.getState().setSearchText('Orders');

    expect(useExplorerUiStore.getState().searchText).toBe('Orders');
  });
});
