import { useMemo } from 'react';

import { buildTree } from '../components/Explorer/build-tree';
import { ExplorerRow, getVisibleRows, NewEntryPlacement } from '../components/Explorer/visible-rows';
import { useExplorerUiStore } from '../store/explorer/explorer-ui.store';
import { useFilesUiStore } from '../store/files/use-files-ui-store';

interface VisibleRowsOptions {
  /** Where the name field of a new file or folder goes, while one is open */
  newEntry?: NewEntryPlacement;
  /** The path of the file or folder being renamed */
  renamingPath?: string;
}

/**
 * The rows of the Explorer tree that are shown, from the files of the project and the Explorer's expanded folders and
 * search. The rows are only rebuilt when one of these, the new entry or the path being renamed changes.
 */
export const useVisibleRows = ({ newEntry, renamingPath }: VisibleRowsOptions): ExplorerRow[] => {
  const entries = useFilesUiStore((state) => state.entries);
  const expandedFolders = useExplorerUiStore((state) => state.expandedFolders);
  const searchText = useExplorerUiStore((state) => state.searchText);
  const tree = useMemo(() => buildTree(entries), [entries]);

  return useMemo(
    () => getVisibleRows(tree, { expandedFolders, searchText, newEntry, renamingPath }),
    [tree, expandedFolders, searchText, newEntry, renamingPath],
  );
};
