import { useEffect } from 'react';

import { FlattenedNode } from '../models/datamapper/document-tree';
import { useDocumentTreeStore } from '../store/document-tree.store';

/**
 * Publishes the paths of a document's rendered rows, in display order, to the document tree store, so out-of-view
 * mapping lines can tell which side of the viewport a row is on.
 * @param documentNodeId - the document the rows belong to
 * @param flattenedNodes - the rendered rows in display order
 */
export const usePublishDocumentRowPaths = (documentNodeId: string, flattenedNodes: FlattenedNode[]): void => {
  const setDocumentRowPaths = useDocumentTreeStore((state) => state.setDocumentRowPaths);

  useEffect(
    function publishDocumentRowPaths() {
      setDocumentRowPaths(
        documentNodeId,
        flattenedNodes.map((flattenedNode) => flattenedNode.path),
      );
    },
    [documentNodeId, flattenedNodes, setDocumentRowPaths],
  );
};
