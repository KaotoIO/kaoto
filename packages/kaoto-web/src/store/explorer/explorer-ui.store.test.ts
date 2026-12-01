import { describe, expect, it } from 'vitest';

import { ExplorerUiState, useExplorerUiStore } from './explorer-ui.store';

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

describe('the mode of the Explorer', () => {
  it('starts browsing', () => {
    expect(useExplorerUiStore.getState().mode).toEqual({ kind: 'browse' });
  });

  it('renames an entry', () => {
    useExplorerUiStore.getState().startRename('k1', 'routes/a.yaml');

    expect(useExplorerUiStore.getState().mode).toEqual({ kind: 'rename', entryKey: 'k1', path: 'routes/a.yaml' });
  });

  it('creates inline, with the search cleared and the folders on the path expanded in one update', () => {
    useExplorerUiStore.getState().setSearchText('orders');
    const updates: unknown[] = [];
    useExplorerUiStore.subscribe((state) => updates.push(state));

    useExplorerUiStore.getState().startCreate('folder', 'routes/async');

    expect(updates).toHaveLength(1);
    expect(useExplorerUiStore.getState()).toMatchObject({
      searchText: '',
      expandedFolders: { routes: true, 'routes/async': true },
      mode: { kind: 'create', entryKind: 'folder', folderPath: 'routes/async' },
    });
  });

  it('gives every start of creating a field key of its own', () => {
    useExplorerUiStore.getState().startCreate('file', '');
    const first = useExplorerUiStore.getState().mode;

    useExplorerUiStore.getState().startCreate('file', '');

    expect(useExplorerUiStore.getState().mode).not.toEqual(first);
  });

  it('asks to delete an entry, with the path taken now', () => {
    useExplorerUiStore.getState().requestDelete('k1', 'folder', 'routes');

    expect(useExplorerUiStore.getState().mode).toEqual({
      kind: 'delete',
      entryKey: 'k1',
      entryKind: 'folder',
      path: 'routes',
    });
  });

  it('opens the Create new file dialog and goes back to browsing', () => {
    useExplorerUiStore.getState().openCreateModal();
    expect(useExplorerUiStore.getState().mode).toEqual({ kind: 'create-modal' });

    useExplorerUiStore.getState().finishMode();

    expect(useExplorerUiStore.getState().mode).toEqual({ kind: 'browse' });
  });

  it.each([
    ['the field of that entry', 'k1', true, { kind: 'browse' }],
    ['the field of another entry', 'k2', false, { kind: 'rename', entryKey: 'k1', path: 'a.yaml' }],
  ])('finishes renaming for %s: %s', (_, finishedKey, closes, modeAfter) => {
    useExplorerUiStore.getState().startRename('k1', 'a.yaml');

    const closed = useExplorerUiStore.getState().finishRename(finishedKey);

    expect(closed).toBe(closes);
    expect(useExplorerUiStore.getState().mode).toEqual(modeAfter);
  });

  it('ignores a late report of a new entry field that another one has replaced', () => {
    useExplorerUiStore.getState().startCreate('file', '');
    const replaced = useExplorerUiStore.getState().mode;
    useExplorerUiStore.getState().startCreate('folder', '');
    const current = useExplorerUiStore.getState().mode;

    const closed = replaced.kind === 'create' && useExplorerUiStore.getState().finishCreate(replaced.fieldKey);

    expect(closed).toBe(false);
    expect(useExplorerUiStore.getState().mode).toBe(current);
  });

  it('finishes creating for the field open now', () => {
    useExplorerUiStore.getState().startCreate('file', '');
    const { mode } = useExplorerUiStore.getState();

    const closed = mode.kind === 'create' && useExplorerUiStore.getState().finishCreate(mode.fieldKey);

    expect(closed).toBe(true);
    expect(useExplorerUiStore.getState().mode).toEqual({ kind: 'browse' });
  });

  it('does not finish renaming while creating', () => {
    useExplorerUiStore.getState().startCreate('file', '');

    expect(useExplorerUiStore.getState().finishRename('k1')).toBe(false);
    expect(useExplorerUiStore.getState().mode.kind).toBe('create');
  });
});

describe('the focused row and the target of a new entry', () => {
  it('remembers the row focused last as the tab stop and as the target of the next new entry', () => {
    useExplorerUiStore.getState().rememberFocusedRow('k1', 'routes');

    expect(useExplorerUiStore.getState()).toMatchObject({ focusedRowId: 'k1', newEntryTarget: 'routes' });
  });

  it('changes the target of a new entry without changing the focused row', () => {
    useExplorerUiStore.getState().rememberFocusedRow('k1', 'routes');

    useExplorerUiStore.getState().setNewEntryTarget(undefined);

    expect(useExplorerUiStore.getState()).toMatchObject({ focusedRowId: 'k1', newEntryTarget: undefined });
  });
  it.each([
    ['the folder itself', 'routes', 'flows'],
    ['a folder in it', 'routes/orders', 'flows/orders'],
    ['a folder that only starts with the same name', 'routes-old', 'routes-old'],
  ])('moves the target of a new entry along with a moved folder: %s', (_, target, targetAfter) => {
    useExplorerUiStore.getState().setNewEntryTarget(target);

    useExplorerUiStore.getState().moveFolderPaths('routes', 'flows');

    expect(useExplorerUiStore.getState().newEntryTarget).toBe(targetAfter);
  });

  it.each([
    ['the folder itself', 'routes', undefined],
    ['a folder in it', 'routes/orders', undefined],
    ['a folder that only starts with the same name', 'routes-old', 'routes-old'],
  ])('forgets the target of a new entry inside a deleted folder: %s', (_, target, targetAfter) => {
    useExplorerUiStore.getState().setNewEntryTarget(target);

    useExplorerUiStore.getState().forgetFolderPaths('routes');

    expect(useExplorerUiStore.getState().newEntryTarget).toBe(targetAfter);
  });
});

describe('the text of an open name field', () => {
  it('starts with no text, so that the field shows the name it opens with', () => {
    useExplorerUiStore.getState().startRename('k1', 'k1.yaml');

    expect(useExplorerUiStore.getState().fieldText).toBeUndefined();
  });

  it('keeps the typed text while the field is open', () => {
    useExplorerUiStore.getState().startRename('k1', 'k1.yaml');

    useExplorerUiStore.getState().setFieldText('orders-v2.camel.yaml');

    expect(useExplorerUiStore.getState().fieldText).toBe('orders-v2.camel.yaml');
  });

  it.each([
    [
      'renaming another entry',
      (state: ExplorerUiState) => {
        state.startRename('k2', 'k2.yaml');
      },
    ],
    [
      'creating',
      (state: ExplorerUiState) => {
        state.startCreate('file', '');
      },
    ],
    [
      'asking to delete',
      (state: ExplorerUiState) => {
        state.requestDelete('k1', 'file', 'a.yaml');
      },
    ],
    [
      'opening the dialog',
      (state: ExplorerUiState) => {
        state.openCreateModal();
      },
    ],
    ['finishing the field', (state: ExplorerUiState) => state.finishRename('k1')],
    [
      'browsing',
      (state: ExplorerUiState) => {
        state.finishMode();
      },
    ],
  ])('forgets the text on %s', (_, changeMode) => {
    useExplorerUiStore.getState().startRename('k1', 'k1.yaml');
    useExplorerUiStore.getState().setFieldText('typed');

    changeMode(useExplorerUiStore.getState());

    expect(useExplorerUiStore.getState().fieldText).toBeUndefined();
  });

  it('keeps the text when a late report of a replaced field comes in', () => {
    useExplorerUiStore.getState().startRename('k1', 'k1.yaml');
    useExplorerUiStore.getState().startRename('k2', 'k2.yaml');
    useExplorerUiStore.getState().setFieldText('typed');

    useExplorerUiStore.getState().finishRename('k1');

    expect(useExplorerUiStore.getState().fieldText).toBe('typed');
  });
});
