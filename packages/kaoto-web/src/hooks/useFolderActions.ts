import { useCallback } from 'react';

import { useExplorerUiStore } from '../store/explorer/explorer-ui.store';
import { useFilesUiStoreApi } from '../store/files/use-files-ui-store';

interface FolderActions {
  /** Moves the folder and what it holds; the Explorer keeps its folders expanded under the new path */
  moveFolder(key: string, fromPath: string, toPath: string): Promise<void>;
  /** Removes the folder and what it holds; the Explorer forgets its folders */
  removeFolder(key: string, folderPath: string): Promise<void>;
}

/**
 * Moving and removing a folder, the one change that both the files UI store and the Explorer UI store have to follow:
 * the files store changes the entries, then the Explorer store its folder paths. Neither store reads the other.
 */
export const useFolderActions = (): FolderActions => {
  const filesStore = useFilesUiStoreApi();

  const moveFolder = useCallback(
    async (key: string, fromPath: string, toPath: string) => {
      await filesStore.getState().moveFolder(key, toPath);
      useExplorerUiStore.getState().moveFolderPaths(fromPath, toPath);
    },
    [filesStore],
  );

  const removeFolder = useCallback(
    async (key: string, folderPath: string) => {
      await filesStore.getState().removeFolder(key);
      useExplorerUiStore.getState().forgetFolderPaths(folderPath);
    },
    [filesStore],
  );

  return { moveFolder, removeFolder };
};
