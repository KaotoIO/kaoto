import { create } from 'zustand';

import { folderAndParentPaths, isInFolder } from '../../services/files/file-path';

/**
 * The UI state of the Explorer that only the Explorer uses. It knows files by their path only, so it works without the
 * files UI store, which holds the entries.
 */
export interface ExplorerUiState {
  /** The folders the user expanded or collapsed, by folder path; a folder that is not here is collapsed */
  expandedFolders: Record<string, boolean>;
  /** The text in the search field, as typed */
  searchText: string;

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

/**
 * The UI store of the Explorer: kaoto-web shows one project at a time, so one store serves the app.
 * At first: nothing expanded, no search.
 */
export const useExplorerUiStore = create<ExplorerUiState>()((set, get) => ({
  expandedFolders: {},
  searchText: '',

  setFolderExpanded: (folderPath, isExpanded) => {
    set((state) => ({ expandedFolders: { ...state.expandedFolders, [folderPath]: isExpanded } }));
  },

  expandFolderAndParents: (folderPath) => {
    const { expandedFolders } = get();
    const collapsedPaths = folderAndParentPaths(folderPath).filter((path) => !expandedFolders[path]);
    if (collapsedPaths.length === 0) return;
    set({ expandedFolders: { ...expandedFolders, ...Object.fromEntries(collapsedPaths.map((path) => [path, true])) } });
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
}));
