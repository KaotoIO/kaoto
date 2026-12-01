import { useMemo } from 'react';

import { buildTree } from '../components/Explorer/build-tree';
import { ExplorerRow, getVisibleRows } from '../components/Explorer/visible-rows';
import { useExplorerUiStore } from '../store/explorer/explorer-ui.store';
import { useFilesUiStore } from '../store/files/use-files-ui-store';

/**
 * The rows of the Explorer tree that are shown, from the files of the project and the Explorer's expanded folders,
 * search and mode, each read from its store as it is. The rows are only rebuilt when one of these changes.
 */
export const useVisibleRows = (): ExplorerRow[] => {
  const entries = useFilesUiStore((state) => state.entries);
  const expandedFolders = useExplorerUiStore((state) => state.expandedFolders);
  const searchText = useExplorerUiStore((state) => state.searchText);
  const mode = useExplorerUiStore((state) => state.mode);
  const tree = useMemo(() => buildTree(entries), [entries]);

  return useMemo(
    () => getVisibleRows(tree, { expandedFolders, searchText, mode }),
    [tree, expandedFolders, searchText, mode],
  );
};
