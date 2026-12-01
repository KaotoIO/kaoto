import { create } from 'zustand';

import { folderAndParentPaths, isInFolder } from '../../services/files/file-path';
import { EntryKind } from '../../services/files/files-storage';

/**
 * What the Explorer is doing; these exclude each other, so that starting one ends the other. A field that is still
 * storing its name when another mode starts reports late, and its report is then ignored.
 */
export type ExplorerMode =
  | { kind: 'browse' }
  /** The name field of the entry is open; the path is the one it had when renaming started */
  | { kind: 'rename'; entryKey: string; path: string }
  /** The name field of a new entry is open in the folder, `''` for the root */
  | {
      kind: 'create';
      entryKind: EntryKind;
      folderPath: string;
      /** Unique for the store, so that a new start mounts a new field and a late report of an earlier one never matches */
      fieldKey: number;
    }
  /** The delete confirmation asks about the entry, with its path taken when it was asked for */
  | { kind: 'delete'; entryKey: string; entryKind: EntryKind; path: string }
  /** The Create new file dialog is open */
  | { kind: 'create-modal' };

/**
 * The UI state of the Explorer that only the Explorer uses. It knows files by their path only, so it works without the
 * files UI store, which holds the entries.
 */
export interface ExplorerUiState {
  /** The folders the user expanded or collapsed, by folder path; a folder that is not here is collapsed */
  expandedFolders: Record<string, boolean>;
  /** The text in the search field, as typed */
  searchText: string;
  mode: ExplorerMode;
  /** The row focused last; Tab comes back to it while it is shown */
  focusedRowId: string | undefined;
  /**
   * The folder the next new file or folder goes into: `''` for the root, or `undefined` to follow the open file. Kept
   * apart from `focusedRowId`, as clicking a toolbar button takes the focus away from the row, and it follows rules of
   * its own, see the Explorer.
   */
  newEntryTarget: string | undefined;
  /**
   * The text of the open name field, `undefined` while it shows the name it opened with. Kept here and not in the
   * field, so that a field scrolled out of view and back keeps what was typed. Every change of the mode forgets it.
   */
  fieldText: string | undefined;

  /** Expands or collapses one folder */
  setFolderExpanded(folderPath: string, isExpanded: boolean): void;
  /**
   * Expands the folder and every folder above it, so that what it holds shows. Changes nothing for the root or when
   * they are all expanded already, so that subscribers do not render for nothing.
   */
  expandFolderAndParents(folderPath: string): void;
  /** Keeps the state of a moved folder and of the folders in it, the target of a new entry included, under their new paths */
  moveFolderPaths(fromPath: string, toPath: string): void;
  /**
   * Forgets a deleted folder and the folders in it, so that a new folder of the same name starts collapsed; a new entry
   * meant for one of them follows the open file again
   */
  forgetFolderPaths(folderPath: string): void;
  setSearchText(text: string): void;

  /** Remembers the row as the focused row, and its folder as the target of the next new entry */
  rememberFocusedRow(rowId: string, folderPath: string): void;
  setNewEntryTarget(folderPath: string | undefined): void;
  setFieldText(text: string): void;

  startRename(entryKey: string, path: string): void;
  /**
   * Opens the name field of a new entry in the folder. Clears the search, which would hide the field, and expands the
   * folders down to it, in the same update.
   */
  startCreate(entryKind: EntryKind, folderPath: string): void;
  /**
   * Asks to delete an entry. The confirmation names its full path, so that the user can tell entries of the same name
   * in different folders apart; the path is taken now, while the entry is still in the tree.
   */
  requestDelete(entryKey: string, entryKind: EntryKind, path: string): void;
  openCreateModal(): void;
  /** Back to browsing, e.g. once a dialog closes */
  finishMode(): void;
  /** Closes the name field of the entry; false, and nothing changes, when it is not the field open now */
  finishRename(entryKey: string): boolean;
  /** Closes the name field of a new entry; false, and nothing changes, when it is not the field open now */
  finishCreate(fieldKey: number): boolean;
}

/** The path moved below `toPath` when it is `fromPath` or inside it */
const movedPath = (path: string, fromPath: string, toPath: string) =>
  isInFolder(path, fromPath) ? `${toPath}${path.slice(fromPath.length)}` : path;

/** The folder state with every folder path inside `fromPath` moved below `toPath` */
const movedFolders = (expandedFolders: Record<string, boolean>, fromPath: string, toPath: string) =>
  Object.fromEntries(
    Object.entries(expandedFolders).map(([path, isExpanded]) => [movedPath(path, fromPath, toPath), isExpanded]),
  );

/** The folder state without the folder and the folders in it */
const withoutFolder = (expandedFolders: Record<string, boolean>, folderPath: string) =>
  Object.fromEntries(Object.entries(expandedFolders).filter(([path]) => !isInFolder(path, folderPath)));

/** The folder state with the folder and every folder above it expanded; the same object when they are already */
const withFolderAndParentsExpanded = (expandedFolders: Record<string, boolean>, folderPath: string) => {
  const collapsedPaths = folderAndParentPaths(folderPath).filter((path) => !expandedFolders[path]);
  if (collapsedPaths.length === 0) return expandedFolders;
  return { ...expandedFolders, ...Object.fromEntries(collapsedPaths.map((path) => [path, true])) };
};

/** The state for another mode: the text of a field belongs to the mode it was typed in */
const enter = (mode: ExplorerMode) => ({ mode, fieldText: undefined });

const BROWSE = enter({ kind: 'browse' });

/** The field key of the last new entry started, see the `create` mode */
let lastFieldKey = 0;

/**
 * The UI store of the Explorer: kaoto-web shows one project at a time, so one store serves the app.
 * At first: nothing expanded, no search, browsing.
 */
export const useExplorerUiStore = create<ExplorerUiState>()((set, get) => ({
  expandedFolders: {},
  searchText: '',
  ...BROWSE,
  focusedRowId: undefined,
  newEntryTarget: undefined,

  setFolderExpanded: (folderPath, isExpanded) => {
    set((state) => ({ expandedFolders: { ...state.expandedFolders, [folderPath]: isExpanded } }));
  },

  expandFolderAndParents: (folderPath) => {
    const { expandedFolders } = get();
    const expanded = withFolderAndParentsExpanded(expandedFolders, folderPath);
    if (expanded !== expandedFolders) set({ expandedFolders: expanded });
  },

  moveFolderPaths: (fromPath, toPath) => {
    set((state) => ({
      expandedFolders: movedFolders(state.expandedFolders, fromPath, toPath),
      newEntryTarget:
        state.newEntryTarget === undefined ? undefined : movedPath(state.newEntryTarget, fromPath, toPath),
    }));
  },

  forgetFolderPaths: (folderPath) => {
    set((state) => ({
      expandedFolders: withoutFolder(state.expandedFolders, folderPath),
      newEntryTarget:
        state.newEntryTarget !== undefined && isInFolder(state.newEntryTarget, folderPath)
          ? undefined
          : state.newEntryTarget,
    }));
  },

  setSearchText: (text) => {
    set({ searchText: text });
  },

  rememberFocusedRow: (rowId, folderPath) => {
    set({ focusedRowId: rowId, newEntryTarget: folderPath });
  },

  setNewEntryTarget: (folderPath) => {
    set({ newEntryTarget: folderPath });
  },

  setFieldText: (text) => {
    set({ fieldText: text });
  },

  startRename: (entryKey, path) => {
    set(enter({ kind: 'rename', entryKey, path }));
  },

  startCreate: (entryKind, folderPath) => {
    lastFieldKey += 1;
    set((state) => ({
      searchText: '',
      expandedFolders: withFolderAndParentsExpanded(state.expandedFolders, folderPath),
      ...enter({ kind: 'create', entryKind, folderPath, fieldKey: lastFieldKey }),
    }));
  },

  requestDelete: (entryKey, entryKind, path) => {
    set(enter({ kind: 'delete', entryKey, entryKind, path }));
  },

  openCreateModal: () => {
    set(enter({ kind: 'create-modal' }));
  },

  finishMode: () => {
    set(BROWSE);
  },

  finishRename: (entryKey) => {
    const { mode } = get();
    if (mode.kind !== 'rename' || mode.entryKey !== entryKey) return false;
    set(BROWSE);
    return true;
  },

  finishCreate: (fieldKey) => {
    const { mode } = get();
    if (mode.kind !== 'create' || mode.fieldKey !== fieldKey) return false;
    set(BROWSE);
    return true;
  },
}));
