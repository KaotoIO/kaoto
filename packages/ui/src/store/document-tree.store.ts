import { devtools } from 'zustand/middleware';
import { shallow } from 'zustand/shallow';
import { createWithEqualityFn } from 'zustand/traditional';

import { NodePath } from '../models/datamapper/nodepath';

/** [NodePath]: expansion state */
export type TreeExpansionState = Record<string, boolean>;
export type TreeConnectionPorts = {
  nodes: Record<string, [number, number]>;
  edges: { top?: [number, number]; bottom?: [number, number] };
};

export interface DocumentTreeState {
  /** Map of [document node ID]: {[nodePath]: expansion state} */
  expansionState: Record<string, TreeExpansionState>;
  /** Array of [document node ID]: [nodePath] */
  expansionStateArray: Record<string, string[]>;

  /** Map of [document node ID]: {[nodePath]: connector circle position} */
  nodesConnectionPorts: Record<string, TreeConnectionPorts>;
  /** Array of [document node ID]: [nodePath] */
  nodesConnectionPortsArray: Record<string, string[]>;

  /** Currently selected node for mapping */
  selectedNodePath: string | null;
  selectedNodeIsSource: boolean;

  /**
   * Mapping-tree node path of the XPath input field that should receive focus.
   * Matched by exact equality against the mapping's {@link MappingItem.nodePath}.
   * Automatically cleared after the input receives focus.
   */
  targetXPathInputForFocus: string | null;

  /**
   * When set, the pending focus request restores focus after a structural rebuild: the input
   * honors it only once its row was rebuilt from a render index with a higher generation than this
   * one, and only if focus was lost meanwhile, so it doesn't take focus back from outside the page.
   * Whoever makes the request makes sure focus isn't moving to a control outside the edited row,
   * because the lost-focus check can't tell during a blur. A generation number rather than the
   * index itself keeps the source documents the index refers to out of the store.
   */
  xPathInputFocusRestoreAfter: number | null;

  /** Set the document's connection ports map with fresh data */
  setNodesConnectionPorts: (documentNodeId: string, ports: TreeConnectionPorts) => void;

  /** Toggle expansion state of a node */
  toggleExpansion: (documentNodeId: string, nodePath: string) => void;

  /**
   * Set the document's expansion state with fresh data. A `selectedNodePath` moves the selection
   * along in the same write, for a rebuild that changed the selected row's path.
   */
  setTreeExpansion: (documentNodeId: string, expansionState: TreeExpansionState, selectedNodePath?: string) => void;

  /** Get expansion state of a node */
  isExpanded: (documentNodeId: string, nodePath: string) => boolean;

  /** Selection state management */
  setSelectedNode: (nodePath: string | null, isSource: boolean) => void;
  toggleSelectedNode: (nodePath: string, isSource: boolean) => void;
  clearSelection: () => void;
  isNodeSelected: (nodePath: string, isSource: boolean) => boolean;

  /**
   * Request focus on the XPath input for the given mapping-tree node path. With `restoreAfter`, the
   * generation of the render index the rows were built from, the request only restores focus that the
   * structural rebuild from that index takes away.
   */
  requestXPathInputFocus: (nodePath: string, restoreAfter?: number) => void;

  /** Clear the focus request after the input has received focus. */
  clearXPathInputFocusRequest: () => void;

  /** Check if the XPath input for this mapping-tree node path should receive focus. */
  shouldFocusXPathInput: (nodePath: string) => boolean;

  /** Node path where the "add variable" inline input is shown. */
  addingVariableToNodePath: string | null;
  setAddingVariableTo: (nodePath: string | null) => void;

  /** Variable mapping ID currently being renamed inline. */
  renamingVariableId: string | null;
  setRenamingVariable: (variableId: string | null) => void;

  /** Node ID whose mapping context menu (3-dot) is currently open. */
  openMappingMenuId: string | null;
  setOpenMappingMenuId: (id: string | null) => void;
}

/**
 * Returns the keys with `nodePath` added, keeping document order as far as the keys allow. A new key goes after
 * the last key of its closest listed ancestor's subtree, or at the end when no ancestor is listed.
 * Existing keys are returned unchanged. The position among siblings is unknown here, so the next
 * `setTreeExpansion` (which rebuilds the keys in tree order) remains the source of truth.
 */
function getKeysWithPathInserted(keys: string[], nodePath: string): string[] {
  if (keys.includes(nodePath)) return keys;

  const path = new NodePath(nodePath);
  while (path.pathSegments.length > 0) {
    path.pathSegments = path.pathSegments.slice(0, -1);
    const ancestor = path.toString();
    if (!keys.includes(ancestor)) continue;

    const subtreePrefix = ancestor.endsWith('/') ? ancestor : `${ancestor}/`;
    const lastSubtreeIndex = keys.reduce(
      (lastIndex, key, index) => (key === ancestor || key.startsWith(subtreePrefix) ? index : lastIndex),
      -1,
    );
    return [...keys.slice(0, lastSubtreeIndex + 1), nodePath, ...keys.slice(lastSubtreeIndex + 1)];
  }
  return [...keys, nodePath];
}

export const useDocumentTreeStore = createWithEqualityFn<DocumentTreeState>()(
  devtools(
    (set, get) => ({
      expansionState: {},
      expansionStateArray: {},
      nodesConnectionPorts: {},
      nodesConnectionPortsArray: {},
      selectedNodePath: null,
      selectedNodeIsSource: false,
      targetXPathInputForFocus: null,
      xPathInputFocusRestoreAfter: null,
      addingVariableToNodePath: null,
      renamingVariableId: null,
      openMappingMenuId: null,

      setNodesConnectionPorts: (documentNodeId: string, ports: TreeConnectionPorts) => {
        set((state) => ({
          nodesConnectionPorts: {
            ...state.nodesConnectionPorts,
            [documentNodeId]: ports,
          },
          nodesConnectionPortsArray: {
            ...state.nodesConnectionPortsArray,
            [documentNodeId]: Object.keys(ports.nodes),
          },
        }));
      },

      toggleExpansion: (documentNodeId: string, nodePath: string) => {
        const isExpanded = get().isExpanded(documentNodeId, nodePath);
        set((state) => ({
          expansionState: {
            ...state.expansionState,
            [documentNodeId]: {
              ...state.expansionState[documentNodeId],
              [nodePath]: !isExpanded,
            },
          },
          expansionStateArray: {
            ...state.expansionStateArray,
            [documentNodeId]: getKeysWithPathInserted(state.expansionStateArray[documentNodeId] ?? [], nodePath),
          },
        }));
      },

      setTreeExpansion: (documentNodeId: string, expansionState: TreeExpansionState, selectedNodePath?: string) => {
        set((state) => ({
          expansionState: { ...state.expansionState, [documentNodeId]: expansionState },
          expansionStateArray: { ...state.expansionStateArray, [documentNodeId]: Object.keys(expansionState) },
          ...(selectedNodePath === undefined ? {} : { selectedNodePath }),
        }));
      },

      isExpanded: (documentNodeId: string, nodePath: string) => {
        return get().expansionState[documentNodeId]?.[nodePath] ?? false;
      },

      setSelectedNode: (nodePath, isSource) => {
        set({ selectedNodePath: nodePath, selectedNodeIsSource: isSource });
      },

      toggleSelectedNode: (nodePath, isSource) => {
        const current = get().selectedNodePath;
        set({
          selectedNodePath: current === nodePath ? null : nodePath,
          selectedNodeIsSource: current === nodePath ? false : isSource,
        });
      },

      clearSelection: () => {
        set({ selectedNodePath: null, selectedNodeIsSource: false });
      },

      isNodeSelected: (nodePath, isSource) => {
        return get().selectedNodePath === nodePath && get().selectedNodeIsSource === isSource;
      },

      requestXPathInputFocus: (mappingNodePath: string, restoreAfter?: number) => {
        set({ targetXPathInputForFocus: mappingNodePath, xPathInputFocusRestoreAfter: restoreAfter ?? null });
      },

      clearXPathInputFocusRequest: () => {
        set({ targetXPathInputForFocus: null, xPathInputFocusRestoreAfter: null });
      },

      shouldFocusXPathInput: (mappingNodePath: string) => {
        return get().targetXPathInputForFocus === mappingNodePath;
      },

      setAddingVariableTo: (nodePath: string | null) => {
        set({ addingVariableToNodePath: nodePath, renamingVariableId: null });
      },

      setRenamingVariable: (variableId: string | null) => {
        set({ renamingVariableId: variableId, addingVariableToNodePath: null });
      },

      setOpenMappingMenuId: (id: string | null) => {
        set({ openMappingMenuId: id });
      },
    }),
    { name: 'Document Tree Store' },
  ),
  shallow,
);
