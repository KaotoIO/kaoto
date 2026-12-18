import { IField, IParentType } from '../../models/datamapper/document';
import { DocumentTree } from '../../models/datamapper/document-tree';
import { DocumentTreeNode } from '../../models/datamapper/document-tree-node';
import {
  CopyOfSelector,
  FieldItem,
  InstructionItem,
  MappingItem,
  MappingParentType,
  MappingTree,
} from '../../models/datamapper/mapping';
import { NodePath } from '../../models/datamapper/nodepath';
import { DocumentNodeData, TargetDocumentNodeData, TargetRenderIndex } from '../../models/datamapper/visualization';
import { TreeExpansionState, useDocumentTreeStore } from '../../store/document-tree.store';
import { processTreeNode } from '../../utils';
import { CopyOfPlacementService } from '../mapping/copy-of-placement.service';
import { TreeParsingService } from './tree-parsing.service';

/** A mapping item drawn as a field row: a FieldItem, or a copy-of drawn on the row of the field it is 1-to-1 with. */
type FieldRowItem = FieldItem | CopyOfSelector;

/** Whether a field row a target tree rebuild diffs was created or removed since the previous build. */
type FieldRowTransition = 'create' | 'remove';

/**
 * A field row as of a snapshot: its visual path and the field it is drawn on. The field is recorded because a
 * copy-of's field is derived from its expression, which can be edited before the next snapshot is compared.
 */
interface FieldRow {
  path: string;
  field: IField;
}

type FieldRowSnapshot = Map<FieldRowItem, FieldRow>;

/**
 * Manages tree UI state: creation, expansion toggling, and node invalidation.
 *
 * Owns domain-specific logic for expansion state reconciliation across tree rebuilds.
 * The store ({@link useDocumentTreeStore}) is a pure data layer — it provides a
 * direct setter via `setTreeExpansion`, but has no knowledge of field identity or
 * node type transitions.
 *
 * **How expansion is preserved across mapping create/remove transitions:**
 *
 * When a mapping is created on a target field the node transitions from
 * `TargetFieldNodeData` (path segment = `field.id`) to `FieldItemNodeData`, or to
 * `CopyOfFieldNodeData` for a copy-of drawn on the field's row (path segment = `mapping.id`
 * either way), so every descendant's path string changes and
 * all expansion entries would be orphaned.
 *
 * `createTree` resolves this with two cooperating steps:
 *
 * 1. **Path migration (Step 1):** For target document rebuilds, `buildPathMap` diffs the
 *    previous field row snapshot against the new {@link MappingTree} and computes a
 *    full-path substitution map: old visual path → new visual path for every `FieldRowItem` that
 *    exists in one tree but not the other (create: absent in old → present in new; remove:
 *    present in old → absent in new). `FieldRowItem` objects are stable across rebuilds —
 *    `refreshMappingTree` re-parents the same instances — so identity comparison gives exact
 *    pairs (an item drawn on another field in the two snapshots counts as removed and created). The mapped (new) path is derived by `collectFieldRows` (the mapping id, or the
 *    member's `field.id` for a substituted non-collection member); the unmapped (old) path comes
 *    from `computeUnmappedPath`: the row path of the nearest field row above it plus the field's
 *    own segment, since instruction rows never show unmapped fields. The map is applied via
 *    `applyPathMigration` using prefix replacement, so entire subtrees are migrated in one pass
 *    regardless of depth.
 *    Source and parameter panels have no MappingTree and are skipped entirely (path map
 *    will be empty).
 *
 *    A `FieldRowItem` present in both snapshots whose visual path changed has moved: a guard around
 *    it was shown or hidden, or it was wrapped in an instruction. Its old path maps to its new one,
 *    and an ancestor row inserted above it under an expanded parent, such as the `if` a demoted
 *    guard shows as, is seeded expanded unless the store already has an entry for it, so the moved
 *    row stays visible. The snapshot skips the segments of guards the {@link TargetRenderIndex}
 *    absorbs, because those have no row. The selected node path moves with the same map.
 *
 *    **Known gap:** if-wrapping of a selected wrapper member inserts a new segment into an
 *    already-mapped path that cannot be expressed as a simple prefix substitution. This case
 *    is a known limitation and is not handled; expansion keys under if-wrapped nodes will be
 *    dropped when the wrapping is added.
 *
 * 2. **Verbatim carry-over + prune (Step 2):** `reconcileExpansion` seeds `newExpansionState`
 *    from a verbatim copy of the current (already-migrated) store state, preserving deep
 *    entries that are absent from the parse frontier. It then prunes orphaned keys — any key
 *    that is neither equal to, nor a `/`-descendant of, a live content-root path — to prevent
 *    unbounded memory growth across schema swaps. Keys for nodes that disappear underneath a
 *    surviving content root are not pruned. Finally it overlays the frontier walk's computed
 *    values on top.
 *
 * NOTE: `reparseExpandedNodes` runs before `reconcileExpansion` so that the frontier overlay
 * sees nodes that were expanded-but-unparsed.
 */
export class TreeUIService {
  private static readonly trees: Map<string, DocumentTree> = new Map();
  /**
   * Snapshot of `FieldRowItem` instances present in the MappingTree at the time `createTree`
   * was last called for a given document node ID, each with its visual path and the field its row is
   * drawn on.
   *
   * The MappingTree is mutated in place between renders (items are added/removed before
   * `refreshMappingTree` creates a new tree shell). A direct diff of old vs new MappingTree
   * objects would therefore always see the same items on both sides. By snapshotting the
   * field row set at tree-creation time we can compare against the next call's MappingTree
   * and correctly detect which items were added, removed or moved since the previous render. The
   * field is recorded because a copy-of's field is derived from its expression, which can be edited
   * before the next diff.
   */
  private static readonly fieldRowSnapshots: Map<string, FieldRowSnapshot> = new Map();

  /**
   * Create and register a tree for a document node.
   *
   * When a tree already exists for the same document node ID (i.e., a rebuild):
   * 1. For target documents, `buildPathMap` diffs the previous field row snapshot against the
   *    new MappingTree to produce a full-path substitution map for create, remove and move
   *    transitions, then `applyPathMigration` rewrites the current expansion state in-memory and
   *    `seedMovedAncestors` expands the rows a move inserted above a moved row.
   *    Source/parameter panels skip this step.
   * 2. The new tree is stored; `reconcileExpansion` does a verbatim carry-over + prune + frontier
   *    overlay and the result is written via a single `setTreeExpansion` call, which also moves the
   *    selected target row to its new path (`migrateSelection`).
   */
  static createTree(documentNodeData: DocumentNodeData): DocumentTree {
    const id = documentNodeData.id;

    // Step 0: capture the old field row snapshot (may be undefined on first build)
    const oldSnapshot = this.fieldRowSnapshots.get(id);
    // Read expansionState fresh from the store — do NOT cache store.expansionState via an
    // earlier getState() snapshot: Zustand's set() replaces the expansionState object reference,
    // so a snapshot taken before a prior setTreeExpansion call will have a stale reference.
    const currentExpansion = useDocumentTreeStore.getState().expansionState[id] ?? {};

    // Build and parse the new tree
    const tree = new DocumentTree(documentNodeData);
    TreeParsingService.parseTree(tree);

    // Step 1: build a full-path substitution map from the mapping-tree diff and apply it
    // in-memory so reconcileExpansion already sees migrated keys. No store write here —
    // setTreeExpansion below is the single write, so React never sees a half-migrated state.
    //
    // Only target documents carry a MappingTree; source/parameter panels are skipped.
    // oldSnapshot captures the field rows as of the PREVIOUS createTree call, before any
    // subsequent mutations to the MappingTree object.
    let pathMap: Map<string, string>;
    let movedPaths: [string, string][] = [];
    if (documentNodeData instanceof TargetDocumentNodeData && oldSnapshot) {
      const newSnapshot = TreeUIService.collectFieldRows(documentNodeData.mappingTree, documentNodeData.renderIndex);
      movedPaths = TreeUIService.collectMovedPaths(oldSnapshot, newSnapshot);
      pathMap = TreeUIService.buildPathMap(oldSnapshot, newSnapshot, movedPaths);
      // Store the new snapshot for the next diff.
      this.fieldRowSnapshots.set(id, newSnapshot);
    } else {
      pathMap = new Map();
      // First build for this ID — take an initial snapshot for the next diff.
      if (documentNodeData instanceof TargetDocumentNodeData) {
        this.fieldRowSnapshots.set(
          id,
          TreeUIService.collectFieldRows(documentNodeData.mappingTree, documentNodeData.renderIndex),
        );
      }
    }

    const migratedExpansion = TreeUIService.seedMovedAncestors(
      pathMap.size > 0 ? TreeUIService.applyPathMigration(currentExpansion, pathMap) : currentExpansion,
      movedPaths,
    );

    this.trees.set(id, tree);

    // Step 2: re-parse expanded-but-unparsed nodes BEFORE reconcileExpansion so the
    // frontier overlay sees them, then do verbatim carry-over + prune + overlay.
    TreeUIService.reparseExpandedNodes(tree, migratedExpansion);
    const newExpansion = TreeUIService.reconcileExpansion(tree, migratedExpansion);
    const selectedNodePath = TreeUIService.migrateSelection(documentNodeData, pathMap, movedPaths);
    // Single atomic store write — React never sees a half-migrated intermediate state.
    useDocumentTreeStore.getState().setTreeExpansion(tree.documentNodeId, newExpansion, selectedNodePath);

    return tree;
  }

  static getTree(documentNodeId: string): DocumentTree | undefined {
    return this.trees.get(documentNodeId);
  }

  /**
   * Forgets every tree created so far, with the field row snapshots their next builds would diff against: a
   * forgotten tree has no expansion to carry over.
   */
  static clear(): void {
    this.trees.clear();
    this.fieldRowSnapshots.clear();
  }

  /**
   * Toggle node expansion and update store
   */
  static toggleNode(documentNodeId: string, nodePath: string): void {
    const tree = this.trees.get(documentNodeId);
    if (!tree) return;

    const node = tree.findNodeByPath(nodePath);
    if (!node) return;

    const store = useDocumentTreeStore.getState();

    if (!node.isParsed) {
      TreeParsingService.parseTreeNode(node);
    }

    store.toggleExpansion(documentNodeId, nodePath);
  }

  /**
   * Re-parse any tree nodes that are marked as expanded in the store but were not reached
   * by the initial parseTree frontier walk (their children array is empty).
   * This ensures flatten() can actually show their children after a rebuild, and that
   * the frontier overlay in `reconcileExpansion` sees these nodes as parsed.
   * Only processes nodes that are both expanded (store=true) and unparsed (isParsed=false).
   *
   * NOTE: call this BEFORE `reconcileExpansion` so the frontier overlay correctly reflects
   * the parsed state. For unmapped below-frontier nodes this is the only pass that
   * materialises subtrees — do not remove without adding a replacement.
   */
  private static reparseExpandedNodes(tree: DocumentTree, expansionState: TreeExpansionState): void {
    const reparse = (node: DocumentTreeNode): void => {
      if (!node.isParsed && expansionState[node.path] === true) {
        TreeParsingService.parseTreeNode(node);
      }
      for (const child of node.children) {
        reparse(child);
      }
    };
    for (const contentRoot of tree.contentRoots) {
      reparse(contentRoot);
    }
  }

  /**
   * Invalidate a tree node and all its descendants.
   * Used when a type override or choice selection changes the field structure.
   * The node will be re-parsed on next expansion.
   *
   * @param documentNodeId - The document node ID containing the node
   * @param nodePath - The path of the node to invalidate
   */
  static invalidateNode(documentNodeId: string, nodePath: string): void {
    const tree = this.trees.get(documentNodeId);
    if (!tree) return;

    const node = tree.findNodeByPath(nodePath);
    if (!node) return;

    node.invalidateDescendants();
  }

  /**
   * Verbatim carry-over + prune + frontier overlay reconciliation.
   *
   * The result is keyed by path and its key order carries no meaning: the frontier walk is
   * bounded, so survivors it never reaches are appended wherever they land. Document order
   * comes from the rows the panels render, never from these keys.
   *
   * @param newTree - The freshly built tree.
   * @param migratedExpansion - The already segment-migrated expansion snapshot. Entries that
   *   are absent from the parse frontier are preserved verbatim; orphaned keys (outside every
   *   live content-root prefix) are pruned; finally the frontier walk overlays computed values.
   */
  private static reconcileExpansion(newTree: DocumentTree, migratedExpansion: TreeExpansionState): TreeExpansionState {
    // Step 2a: collect survivors — keys that belong to a live content-root prefix.
    // These are kept verbatim (including below-frontier keys) and pruned otherwise.
    const liveRootPaths = newTree.contentRoots.map((r) => r.path);
    const carried: TreeExpansionState = {};
    for (const [key, value] of Object.entries(migratedExpansion)) {
      if (liveRootPaths.some((rootPath) => key === rootPath || key.startsWith(rootPath + '/'))) {
        carried[key] = value;
      }
    }

    // Step 2b: overlay the frontier walk, then keep any survivors the walk did not emit.
    const newExpansionState: TreeExpansionState = {};

    for (const contentRoot of newTree.contentRoots) {
      processTreeNode(contentRoot, (treeNode) => {
        const isNodeParsed = treeNode.isParsed;
        // If not parsed and already carried over verbatim, skip — do not clobber the
        // stored value with `false`; the carry-over already holds the correct entry.
        if (!isNodeParsed && treeNode.path in carried) {
          newExpansionState[treeNode.path] = carried[treeNode.path];
          return;
        }
        const savedState = carried[treeNode.path];
        newExpansionState[treeNode.path] = isNodeParsed && (savedState ?? true);
      });
    }

    // Append survivors that the frontier walk didn't emit (below-frontier nodes).
    for (const [key, value] of Object.entries(carried)) {
      if (!(key in newExpansionState)) {
        newExpansionState[key] = value;
      }
    }

    return newExpansionState;
  }

  /**
   * Collect every {@link FieldItem}, and every copy-of drawn on a field row
   * ({@link CopyOfPlacementService.getInlineField}), reachable from `tree.children`, mapped to their
   * visual document tree path strings, together with the field each is drawn on.
   *
   * The visual tree path for a `FieldItemNodeData` or `CopyOfFieldNodeData` node is
   * `NodePath.childOf(parentPath, item.id)`
   * applied recursively, identical to how `MappingNodeData` constructs its `path` field — with one
   * exception. A substituted member of a non-collection wrapper is rendered by
   * `doGenerateNodeDataFromWrapperField` from the member field itself, so its node is a
   * `TargetAbstractFieldNodeData`/`TargetChoiceFieldNodeData` whose segment is `field.id`, not the
   * mapping id. See {@link isNonCollectionSelectedWrapper}. The path is therefore built down the
   * walk rather than read from `item.nodePath`, so that the substituted segment also propagates to
   * every descendant.
   *
   * Guards the {@link TargetRenderIndex} absorbs have no row and add no segment.
   *
   * NOTE: do NOT use `TargetRenderService.computeTargetPath` here — it applies the
   * `field.id` substitution to every selected wrapper member, including collection wrappers, which
   * do render at the mapping id. It is for edge-rendering port lookup, where that distinction does
   * not surface.
   *
   * This snapshot is stored at tree-creation time so that a subsequent diff can correctly
   * identify which field rows were added or removed since the previous render — even if the
   * MappingTree object was mutated in place between renders.
   */
  private static collectFieldRows(tree: MappingTree, renderIndex: TargetRenderIndex): FieldRowSnapshot {
    const result: FieldRowSnapshot = new Map();
    const visit = (item: MappingItem, parentPath: NodePath): void => {
      if (renderIndex.isAbsorbed(item)) {
        for (const child of item.children) {
          visit(child, parentPath);
        }
        return;
      }
      const segment =
        item instanceof FieldItem && TreeUIService.isNonCollectionSelectedWrapper(item.field.parent)
          ? item.field.id
          : item.id;
      const path = NodePath.childOf(parentPath, segment);
      if (item instanceof FieldItem || item instanceof CopyOfSelector) {
        const field = TreeUIService.getRowField(item);
        if (field) result.set(item, { path: path.toString(), field });
      }
      for (const child of item.children) {
        visit(child, path);
      }
    };
    for (const child of tree.children) {
      visit(child, tree.nodePath);
    }
    return result;
  }

  /**
   * Diff two field row snapshots and return a full-path substitution map: old visual path → new
   * visual path for every {@link FieldRowItem} that was created or removed (it appears in one snapshot
   * but not the other) or moved (it appears in both at a different visual path, see
   * `collectMovedPaths`). An item in both snapshots drawn on a different field, such as a copy-of whose
   * expression was edited to select another field, is a remove of its old row plus a create of its new
   * one; the old row's field is the one recorded in the old snapshot.
   *
   * **Why object identity works:** `refreshMappingTree` re-parents the *same* `FieldRowItem`
   * instances into the new tree rather than recreating them, so a `FieldRowItem` present in
   * the old snapshot but absent from the new snapshot (or vice versa) unambiguously
   * identifies a create or remove transition, and one present in both gives the exact pair of a
   * move, with nothing to reconstruct. A moved item whose new path the pair of a moved ancestor
   * already produces is left out, so moving a container doesn't add a pair for every descendant.
   *
   * Visual paths (not mapping-tree paths) are used because expansion state keys are keyed on
   * visual paths: the new (mapped) path comes from the `collectFieldRows` snapshot; the old
   * (unmapped) path comes from `computeUnmappedPath`.
   *
   * **Known gap:** if-wrapping of a selected wrapper member changes the visual path of an
   * already-mapped node in a way that cannot be expressed as a prefix substitution. Expansion
   * keys under if-wrapped nodes will be lost when the wrapping is added. This is accepted as
   * a known limitation for a future improvement.
   */
  private static buildPathMap(
    oldItems: FieldRowSnapshot,
    newItems: FieldRowSnapshot,
    movedPaths: [string, string][],
  ): Map<string, string> {
    const pathMap = new Map<string, string>();

    // Create transition: field row absent in old, present in new. Before the field row existed the
    // field was a TargetFieldNodeData; computeUnmappedPath gives that old path, and the item's
    // snapshot path is the new (mapped) path.
    TreeUIService.collectUnambiguousTransitions(newItems, oldItems, 'create', pathMap);

    // Remove transition: field row present in old, absent in new. The item's snapshot path is the
    // old (mapped) path, and computeUnmappedPath gives the reverted TargetFieldNodeData path.
    TreeUIService.collectUnambiguousTransitions(oldItems, newItems, 'remove', pathMap);

    // An item replaced on the same row (a copy-of materialized into a FieldItem, or an empty FieldItem
    // replaced by a copy-of) is a remove and a create through the same unmapped path: chain them so the
    // row keeps its state instead of leaving it on a path no row has. A path a row still has is no
    // intermediate (a copy-of that stays on its path but moved to another field), so it is not chained.
    const newRowPaths = new Set([...newItems.values()].map((row) => row.path));
    const chainedRows: [string, string, string][] = [];
    for (const [oldPath, unmappedPath] of pathMap) {
      if (newRowPaths.has(unmappedPath)) continue;
      const chained = pathMap.get(unmappedPath);
      if (chained !== undefined && chained !== oldPath) chainedRows.push([oldPath, unmappedPath, chained]);
    }
    for (const [oldPath, unmappedPath, chained] of chainedRows) {
      TreeUIService.composeDescendantPairs(pathMap, oldPath, unmappedPath, chained);
      pathMap.set(oldPath, chained);
    }

    for (const [oldPath, newPath] of movedPaths) {
      if (pathMap.has(oldPath) || TreeUIService.isMovedWithAncestor(oldPath, newPath, pathMap)) continue;
      pathMap.set(oldPath, newPath);
    }

    return pathMap;
  }

  /**
   * Composes the pairs of the rows under a replaced row with the replaced row's own chained pair. The row
   * went from `oldPath` through the unmapped `unmappedPath` to `chained`, and the pairs of its descendants
   * are recorded against the unmapped path: one created under the replacing item starts at `unmappedPath`
   * and ends under `chained`, and one removed with the replaced item starts under `oldPath` and ends at
   * `unmappedPath`. Without them, a saved state under the row would only follow the row's prefix and miss
   * the mapping ids in the segments of the descendants.
   */
  private static composeDescendantPairs(
    pathMap: Map<string, string>,
    oldPath: string,
    unmappedPath: string,
    chained: string,
  ): void {
    const composed: [string, string][] = [];
    for (const [from, to] of pathMap) {
      if (from.startsWith(`${unmappedPath}/`)) {
        composed.push([`${oldPath}${from.slice(unmappedPath.length)}`, to]);
      } else if (from.startsWith(`${oldPath}/`) && to.startsWith(`${unmappedPath}/`)) {
        composed.push([from, `${chained}${to.slice(unmappedPath.length)}`]);
      }
    }
    for (const [from, to] of composed) pathMap.set(from, to);
  }

  /**
   * The `[oldPath, newPath]` pairs of every {@link FieldRowItem} present in both snapshots whose visual
   * path changed, e.g. because a guard around it was shown or hidden or it was wrapped.
   */
  private static collectMovedPaths(oldItems: FieldRowSnapshot, newItems: FieldRowSnapshot): [string, string][] {
    const moved: [string, string][] = [];
    for (const [item, newRow] of newItems) {
      const oldRow = oldItems.get(item);
      if (!oldRow || !TreeUIService.isSameRow(oldRow, newRow)) continue;
      if (oldRow.path !== newRow.path) moved.push([oldRow.path, newRow.path]);
    }
    return moved;
  }

  /**
   * Seeds the ancestor rows a move inserted above a moved row as expanded, so the moved row stays
   * visible — e.g. the `if` row a demoted guard now shows as, which would otherwise start collapsed
   * below the parse frontier. Only rows that gained ancestors under their unchanged, expanded parent
   * are considered. A row moved along with a moved ancestor never qualifies, since its old parent's
   * path changed too. The parent's row is parsed, so the inserted rows exist, while under a collapsed
   * parent an inserted row seeded expanded would show an open chevron without children once the user
   * expands the parent. An existing entry is never overwritten, so a container the user collapsed
   * stays collapsed.
   */
  private static seedMovedAncestors(expansion: TreeExpansionState, movedPaths: [string, string][]): TreeExpansionState {
    const seeded: TreeExpansionState = { ...expansion };
    for (const [oldPath, newPath] of movedPaths) {
      const oldParent = TreeUIService.getParentPath(oldPath);
      const gainedAncestors =
        newPath.startsWith(`${oldParent}/`) && TreeUIService.getDepth(newPath) > TreeUIService.getDepth(oldPath);
      if (!gainedAncestors || expansion[oldParent] !== true) continue;
      let ancestor = TreeUIService.getParentPath(newPath);
      while (ancestor.length > oldParent.length) {
        if (!(ancestor in seeded)) seeded[ancestor] = true;
        ancestor = TreeUIService.getParentPath(ancestor);
      }
    }
    return seeded;
  }

  /**
   * The selected target node's path after the rebuild, or `undefined` when it doesn't change. A
   * selected `if` that got absorbed into its field hands the selection to the field's row.
   */
  private static migrateSelection(
    documentNodeData: DocumentNodeData,
    pathMap: Map<string, string>,
    movedPaths: [string, string][],
  ): string | undefined {
    if (!(documentNodeData instanceof TargetDocumentNodeData)) return undefined;
    const { selectedNodePath, selectedNodeIsSource } = useDocumentTreeStore.getState();
    if (!selectedNodePath || selectedNodeIsSource) return undefined;
    const [migratedPath] = Object.keys(TreeUIService.applyPathMigration({ [selectedNodePath]: true }, pathMap));
    if (migratedPath !== selectedNodePath) return migratedPath;
    for (const [oldPath, newPath] of movedPaths) {
      const isAbsorbedParent =
        TreeUIService.getParentPath(oldPath) === selectedNodePath &&
        TreeUIService.getDepth(newPath) < TreeUIService.getDepth(oldPath);
      if (isAbsorbedParent) return newPath;
    }
    return undefined;
  }

  private static getParentPath(path: string): string {
    return path.slice(0, path.lastIndexOf('/'));
  }

  private static isMovedWithAncestor(oldPath: string, newPath: string, pathMap: Map<string, string>): boolean {
    let ancestor = oldPath;
    while (ancestor.includes('/')) {
      ancestor = TreeUIService.getParentPath(ancestor);
      const migratedAncestor = pathMap.get(ancestor);
      if (migratedAncestor !== undefined) return newPath === `${migratedAncestor}${oldPath.slice(ancestor.length)}`;
    }
    return false;
  }

  private static getDepth(path: string): number {
    return path.split('/').length;
  }

  /**
   * For every field row in `source` that is absent from `other`, derive its (oldPath, newPath)
   * pair and record it in `pathMap` — but only when the reconstructed counterpart path is claimed
   * by exactly one item (the multi-sibling guard: a collection mapped/removed multiple times
   * yields an ambiguous path that must be skipped). On a `create` the snapshot path is the new
   * side and the counterpart the old one; on a `remove` it is the other way round.
   */
  private static collectUnambiguousTransitions(
    source: FieldRowSnapshot,
    other: FieldRowSnapshot,
    transition: FieldRowTransition,
    pathMap: Map<string, string>,
  ): void {
    // The "counterpart" path (the reconstructed side) is what can collide across siblings; count
    // its occurrences first, then only emit pairs whose counterpart is unique.
    const counterparts = new Map<FieldRowItem, string>();
    const counterpartCounts = new Map<string, number>();
    for (const [item, row] of source) {
      if (TreeUIService.isSameRowIn(item, row, other)) continue;
      const counterpart = TreeUIService.computeUnmappedPath(item, row.field, other, transition);
      if (counterpart === undefined) continue;
      counterparts.set(item, counterpart);
      counterpartCounts.set(counterpart, (counterpartCounts.get(counterpart) ?? 0) + 1);
    }
    for (const [item, row] of source) {
      const counterpart = counterparts.get(item);
      if (counterpart === undefined) continue;
      const [oldPath, newPath] = transition === 'create' ? [counterpart, row.path] : [row.path, counterpart];
      if (oldPath !== newPath && counterpartCounts.get(counterpart) === 1) {
        pathMap.set(oldPath, newPath);
      }
    }
  }

  /** Whether two snapshot entries of one item are the same row, i.e. the item is still drawn on the same field. */
  private static isSameRow(a: FieldRow, b: FieldRow): boolean {
    return a.field === b.field;
  }

  /**
   * Whether `item` is in `snapshot` on the field of `row`. An item present there on another field, such as a
   * copy-of whose expression now selects another field, is a remove of its old row and a create of its new one.
   */
  private static isSameRowIn(item: FieldRowItem, row: FieldRow, snapshot: FieldRowSnapshot): boolean {
    const other = snapshot.get(item);
    return other !== undefined && TreeUIService.isSameRow(row, other);
  }

  /** The field whose row `item` is drawn on: the field of a FieldItem, or the field a copy-of is 1-to-1 with. */
  private static getRowField(item: FieldRowItem): IField | undefined {
    return item instanceof FieldItem ? item.field : CopyOfPlacementService.getInlineField(item);
  }

  /**
   * Returns true when `node` is a wrapper field with a member already selected —
   * i.e. it is transparent in the visual document tree.
   */
  private static isSelectedWrapper(node: IParentType): boolean {
    if (!('wrapperKind' in node) || !node.wrapperKind) return false;
    if (node.wrapperKind === 'abstract') return node.selectedMemberQName !== undefined;
    return node.selectedMemberIndex !== undefined;
  }

  /**
   * Returns true when `node` is a selected wrapper that collapses onto a single member —
   * i.e. `maxOccurs === 1`, so the member is rendered in the wrapper's own slot rather than at
   * one path per instance.
   *
   * This is the condition under which the visual path of the member and of the wrapper diverge
   * from the mapping tree: `collectFieldRows` substitutes the member's `field.id` for the mapping
   * id, and `computeUnmappedPath` substitutes the wrapper's id for the row a created member
   * FieldItem replaces. Collection wrappers (`maxOccurs !== 1`) render each member at its own
   * per-instance path, so neither substitution applies there.
   */
  private static isNonCollectionSelectedWrapper(node: IParentType): node is IField {
    return TreeUIService.isSelectedWrapper(node) && 'maxOccurs' in node && node.maxOccurs === 1;
  }

  /**
   * The path `item`'s row had before it was created, or has after it was removed, in the tree of
   * `otherItems`, the snapshot without `item`, or `undefined` when there is none. It is the path of
   * the field's unmapped row (see {@link computeUnmappedFieldPath}), except for a member FieldItem
   * created under a selected wrapper that collapses onto one member: when selecting the member
   * creates it, the row before was the wrapper's. When the member was already selected, its row keeps
   * its path, which is the member's `field.id` either way, so the wrapper's id only adds a pair no
   * row has. A removed member FieldItem leaves the member's row in place, since the document holds
   * the selection, and clearing the selection clears the wrapper too.
   * @param item - the field row that was created or removed
   * @param field - the field `item` is drawn on in the snapshot it is in, which a removed copy-of's edited
   * expression no longer tells
   * @param otherItems - the snapshot in which `item` doesn't exist, mapped to visual paths
   * @param transition - whether `item` was created or removed
   */
  private static computeUnmappedPath(
    item: FieldRowItem,
    field: IField,
    otherItems: FieldRowSnapshot,
    transition: FieldRowTransition,
  ): string | undefined {
    const fieldParent = field.parent;
    // Only a FieldItem is rendered in its wrapper's slot (see collectFieldRows). A copy-of takes the segment of
    // its field's unmapped row, which is the field's own id.
    const segment =
      item instanceof FieldItem && transition === 'create' && TreeUIService.isNonCollectionSelectedWrapper(fieldParent)
        ? fieldParent.id
        : field.id;
    return TreeUIService.computeUnmappedFieldPath(item, otherItems, segment);
  }

  /**
   * The path of the row `item`'s field has while it has no mapping, in the tree of `otherItems`, ending
   * in `segment`. That row sits under the row of the nearest field row above `item`, passing through
   * instructions such as an `if` or a `for-each`, whose rows never show unmapped fields, so its path is
   * that row's path plus the segment; rebuilding it from the schema would miss the mapping ids in the
   * segments of mapped ancestors. When that field row was created or removed together with `item`, the
   * path of its own unmapped row is used, the row the unmapped children were drawn under, and a field
   * directly under the document root sits under the document's row. Inside anything else, such as a
   * content-form variable, the field's unmapped row exists independently of `item`, so there is none.
   * @param item - the field row that was created or removed
   * @param otherItems - the snapshot in which `item` doesn't exist, mapped to visual paths
   * @param segment - the last segment of the path
   */
  private static computeUnmappedFieldPath(
    item: FieldRowItem,
    otherItems: FieldRowSnapshot,
    segment: string,
  ): string | undefined {
    let parent: MappingParentType = item.parent;
    while (parent instanceof InstructionItem) {
      parent = parent.parent;
    }
    if (parent instanceof MappingTree) return NodePath.childOf(parent.nodePath, segment).toString();
    if (!(parent instanceof FieldItem)) return undefined;
    const anchorPath =
      otherItems.get(parent)?.path ?? TreeUIService.computeUnmappedFieldPath(parent, otherItems, parent.field.id);
    return anchorPath === undefined ? undefined : `${anchorPath}/${segment}`;
  }

  /**
   * Apply a full-path substitution map to an expansion state in-memory: for each key,
   * if the key equals an old path or starts with `oldPath + '/'`, the matching prefix is
   * replaced with the new path. Prefix-based replacement handles entire subtrees in one pass.
   *
   * Operates on a plain object without touching the Zustand store, so `createTree` can
   * collapse the path migration and the final `setTreeExpansion` into a single store
   * write — preventing React from seeing an intermediate half-migrated state.
   */
  private static applyPathMigration(expansion: TreeExpansionState, pathMap: Map<string, string>): TreeExpansionState {
    // Sort entries longest-first so the most-specific (deepest) prefix is matched first.
    // For a newly-mapped chain ShipOrder → ShipTo → Name, the pathMap has entries at every
    // ancestor level. The key for Name's full old path must match the Name entry (longest),
    // not the ShipOrder entry (shortest) — otherwise only the outermost prefix is swapped
    // and a second pass would be needed.
    const sortedEntries = [...pathMap.entries()].sort((a, b) => b[0].length - a[0].length);

    // Track which result keys were produced by an actual migration (newKey !== key) so that a
    // collision between a migrated key and a pass-through (or stale) key resolves deterministically:
    // the migrated value wins. This happens on revert when the store still holds BOTH the wrapper-
    // segment key and the mapped-prefix key for the same logical node — they collapse to one path.
    const result: TreeExpansionState = {};
    const migratedKeys = new Set<string>();
    for (const [key, value] of Object.entries(expansion)) {
      let newKey = key;
      for (const [oldPath, newPath] of sortedEntries) {
        if (key === oldPath) {
          newKey = newPath;
          break;
        }
        if (key.startsWith(oldPath + '/')) {
          newKey = newPath + key.slice(oldPath.length);
          break;
        }
      }
      const isMigrated = newKey !== key;
      // Skip only when a MIGRATED value already occupies the slot — never let a pass-through
      // clobber a migrated value, but allow a migrated value to overwrite a pass-through.
      if (newKey in result && migratedKeys.has(newKey) && !isMigrated) {
        continue;
      }
      result[newKey] = value;
      if (isMigrated) migratedKeys.add(newKey);
    }
    return result;
  }
}
