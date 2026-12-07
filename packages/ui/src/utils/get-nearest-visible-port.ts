import { NodePath } from '../models/datamapper/nodepath';
import { TreeConnectionPorts, TreeExpansionState } from '../store/document-tree.store';

export interface NearestVisiblePortOptions {
  nodesConnectionPorts: TreeConnectionPorts;
  nodesConnectionPortsArray: string[];
  expansionState: TreeExpansionState;
  /** Paths of the rendered rows in display order, as `DocumentTree.flatten()` gives them */
  documentRowPaths: string[];
  sectionAnchorPort?: [number, number];
}

/**
 * Returns the position of a path among the rows the panel renders, which is the document order the
 * user sees. A path with no row of its own (a field below a collapsed or unparsed ancestor) takes
 * the position of its closest ancestor row, which is where its line would leave the document.
 *
 * @returns The index in `documentRowPaths`, or -1 when neither the path nor any ancestor has a row
 */
function getDocumentOrderIndex(path: string, documentRowPaths: string[]): number {
  const exactIndex = documentRowPaths.indexOf(path);
  if (exactIndex >= 0) return exactIndex;

  const nodePath = new NodePath(path);
  while (nodePath.pathSegments.length > 0) {
    nodePath.pathSegments = nodePath.pathSegments.slice(0, -1);
    const ancestorIndex = documentRowPaths.indexOf(nodePath.toString());
    if (ancestorIndex >= 0) return ancestorIndex;
  }
  return -1;
}

/**
 * Finds the nearest visible connection port for a given node path.
 * If the exact node path doesn't have a connection port (i.e., it's collapsed),
 * walks up the parent hierarchy to find the first ancestor with a registered port.
 *
 * A node with no port at all is out of view, and the line is anchored to the edge marker it left
 * the viewport through. Which edge that is comes from `documentRowPaths`, the rows the panel
 * renders: expansion state says whether a row is open, never where it sits relative to another.
 *
 * @param path - The full path of the node (e.g., "sourceBody:customer://customer/address/zipcode")
 * @param options - Ports, expansion state and row order of the document the path belongs to
 * @returns The position of the nearest visible port, or null if none found
 */
export function getNearestVisiblePort(
  path: string,
  options: NearestVisiblePortOptions,
): { connectionTarget: 'node' | 'edge' | 'parent'; position: [number, number] } {
  const { nodesConnectionPorts, nodesConnectionPortsArray, expansionState, documentRowPaths } = options;

  /*
   * A missing edge marker means the whole section unmounted and `useConnectionPortSync` cleared its
   * port map, so no exact node port can exist either - hence this runs ahead of the lookup below.
   * The section anchor, registered by the still-mounted section header, is the only port left.
   */
  if (!nodesConnectionPorts?.edges?.bottom) {
    if (options.sectionAnchorPort) {
      return { connectionTarget: 'parent', position: options.sectionAnchorPort };
    }
    return { connectionTarget: 'edge', position: [0, 0] };
  }

  /* If the node is present in the connection port map, it's visible. (Not virtualized away nor collapsed) */
  if (nodesConnectionPorts.nodes[path]) {
    return { connectionTarget: 'node', position: nodesConnectionPorts.nodes[path] };
  }

  const nodePath = new NodePath(path);
  while (nodePath.pathSegments.length > 0) {
    // Remove the last segment to get the parent path
    nodePath.pathSegments = nodePath.pathSegments.slice(0, -1);
    const parentPath = nodePath.toString();

    if (nodesConnectionPorts.nodes[parentPath] && !expansionState[parentPath]) {
      return { connectionTarget: 'parent', position: nodesConnectionPorts.nodes[parentPath] };
    }
  }
  /*
   * No ports && no rows means this is a primitive document (header-only,
   * e.g. a schema-less parameter). Its only port lives in `.expansion-panel__summary` and,
   * since it isn't registered here, it's currently scrolled out of the outer
   * `.expansion-panels` viewport (a visible port would have matched the check above) -
   * so it must be treated the same as any other out-of-view node.
   */
  if (nodesConnectionPortsArray.length === 0 && documentRowPaths.length === 0) {
    return { connectionTarget: 'edge', position: nodesConnectionPorts.edges.bottom };
  }

  const firstVisiblePath = nodesConnectionPortsArray.at(0);
  const lastVisiblePath = nodesConnectionPortsArray.at(-1);
  const pathIndex = getDocumentOrderIndex(path, documentRowPaths);

  if (!firstVisiblePath || !lastVisiblePath || pathIndex < 0) {
    return { connectionTarget: 'edge', position: nodesConnectionPorts.edges.bottom };
  }

  /*
   * Every rendered row has its own index, so the comparison is exact whenever both paths have a
   * row - siblings included. The indexes tie only when one of them doesn't: a path hanging below
   * the first visible row (bottom), or, while a rebuild has the ports and the rows briefly out of
   * step, the ancestor row a first visible path without a row of its own falls back to (top).
   */
  const firstVisibleIndex = getDocumentOrderIndex(firstVisiblePath, documentRowPaths);
  const isAboveFirstVisible =
    pathIndex < firstVisibleIndex || (pathIndex === firstVisibleIndex && firstVisiblePath.startsWith(`${path}/`));

  if (isAboveFirstVisible) {
    return { connectionTarget: 'edge', position: nodesConnectionPorts.edges.top ?? nodesConnectionPorts.edges.bottom };
  }

  return { connectionTarget: 'edge', position: nodesConnectionPorts.edges.bottom };
}
