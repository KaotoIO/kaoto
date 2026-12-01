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

  /** Expands or collapses one folder */
  setFolderExpanded(folderPath: string, isExpanded: boolean): void;
  /**
   * Expands the folder and every folder above it, so that what it holds shows. Changes nothing for the root or when
   * they are all expanded already, so that subscribers do not render for nothing.
   */
  expandFolderAndParents(folderPath: string): void;
  /** Keeps the state of a moved folder and of the folders in it under their new paths */
  moveFolderPaths(fromPath: string, toPath: string): void;
  /** Forgets a deleted folder and the folders in it, so that a new folder of the same name starts collapsed */
  forgetFolderPaths(folderPath: string): void;
  setSearchText(text: string): void;

  startRename(entryKey: string, path: string): void;
  /**
   * Opens the name field of a new entry in the folder. Clears the search, which would hide the field, and expands the
   * folders down to it, in the same update.
   */
  startCreate(entryKind: EntryKind, folderPath: string): void;
  requestDelete(entryKey: string, entryKind: EntryKind, path: string): void;
  openCreateModal(): void;
  /** Back to browsing, e.g. once a dialog closes */
  finishMode(): void;
  /** Closes the name field of the entry; false, and nothing changes, when it is not the field open now */
  finishRename(entryKey: string): boolean;
  /** Closes the name field of a new entry; false, and nothing changes, when it is not the field open now */
  finishCreate(fieldKey: number): boolean;
}

/** The folder state with every folder path inside `fromPath` moved below `toPath` */
const movedFolders = (expandedFolders: Record<string, boolean>, fromPath: string, toPath: string) =>
  Object.fromEntries(
    Object.entries(expandedFolders).map(([path, isExpanded]) => [
      isInFolder(path, fromPath) ? `${toPath}${path.slice(fromPath.length)}` : path,
      isExpanded,
    ]),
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

const BROWSE: ExplorerMode = { kind: 'browse' };

/** The field key of the last new entry started, see the `create` mode */
let lastFieldKey = 0;

/**
 * The UI store of the Explorer: kaoto-web shows one project at a time, so one store serves the app.
 * At first: nothing expanded, no search, browsing.
 */
export const useExplorerUiStore = create<ExplorerUiState>()((set, get) => ({
  expandedFolders: {},
  searchText: '',
  mode: BROWSE,

  setFolderExpanded: (folderPath, isExpanded) => {
    set((state) => ({ expandedFolders: { ...state.expandedFolders, [folderPath]: isExpanded } }));
  },

  expandFolderAndParents: (folderPath) => {
    const { expandedFolders } = get();
    const expanded = withFolderAndParentsExpanded(expandedFolders, folderPath);
    if (expanded !== expandedFolders) set({ expandedFolders: expanded });
  },

  moveFolderPaths: (fromPath, toPath) => {
    set((state) => ({ expandedFolders: movedFolders(state.expandedFolders, fromPath, toPath) }));
  },

  forgetFolderPaths: (folderPath) => {
    set((state) => ({ expandedFolders: withoutFolder(state.expandedFolders, folderPath) }));
  },

  setSearchText: (text) => {
    set({ searchText: text });
  },

  startRename: (entryKey, path) => {
    set({ mode: { kind: 'rename', entryKey, path } });
  },

  startCreate: (entryKind, folderPath) => {
    lastFieldKey += 1;
    set((state) => ({
      searchText: '',
      expandedFolders: withFolderAndParentsExpanded(state.expandedFolders, folderPath),
      mode: { kind: 'create', entryKind, folderPath, fieldKey: lastFieldKey },
    }));
  },

  requestDelete: (entryKey, entryKind, path) => {
    set({ mode: { kind: 'delete', entryKey, entryKind, path } });
  },

  openCreateModal: () => {
    set({ mode: { kind: 'create-modal' } });
  },

  finishMode: () => {
    set({ mode: BROWSE });
  },

  finishRename: (entryKey) => {
    const { mode } = get();
    if (mode.kind !== 'rename' || mode.entryKey !== entryKey) return false;
    set({ mode: BROWSE });
    return true;
  },

  finishCreate: (fieldKey) => {
    const { mode } = get();
    if (mode.kind !== 'create' || mode.fieldKey !== fieldKey) return false;
    set({ mode: BROWSE });
    return true;
  },
}));
