import './TargetPanel.scss';

import { Label } from '@patternfly/react-core';
import { FunctionComponent, useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { Virtuoso } from 'react-virtuoso';

import { useConnectionPortSync } from '../../hooks/useConnectionPortSync.hook';
import { useDataMapper } from '../../hooks/useDataMapper';
import { usePublishDocumentRowPaths } from '../../hooks/usePublishDocumentRowPaths.hook';
import { DocumentType } from '../../models/datamapper/document';
import { MappingActionKind } from '../../models/datamapper/mapping-action';
import { TargetDocumentNodeData } from '../../models/datamapper/visualization';
import { MappingActionRegistryService } from '../../services/visualization/mapping-action-registry.service';
import { TreeUIService } from '../../services/visualization/tree-ui.service';
import { VisualizationService } from '../../services/visualization/visualization.service';
import { useDocumentTreeStore } from '../../store/document-tree.store';
import { DeleteMappingItemAction } from '../Document/actions/DeleteMappingItemAction';
import { MappingContextMenuAction } from '../Document/actions/MappingMenu/MappingContextMenuAction';
import { XPathEditorAction } from '../Document/actions/XPathEditorAction';
import { XPathInputAction } from '../Document/actions/XPathInputAction';
import { DocumentHeader } from '../Document/BaseDocument';
import { EdgeMarkerPort } from '../Document/EdgeMarkerPort';
import { TargetDocumentNodeWithContextMenu } from '../Document/TargetDocumentNode';
import { ExpansionPanel } from '../ExpansionPanels/ExpansionPanel';
import { ExpansionPanels } from '../ExpansionPanels/ExpansionPanels';
import {
  PANEL_COLLAPSED_HEIGHT,
  TARGET_PANEL_DEFAULT_HEIGHT,
  TARGET_PANEL_MIN_HEIGHT,
  VIRTUOSO_OVERSCAN,
} from '../ExpansionPanels/panel-dimensions';
import { getTargetRowKeys } from './target-row-keys';

export const TargetPanel: FunctionComponent = () => {
  const { targetBodyDocument, mappingTree, structuralMappingTree, targetRenderIndex, refreshMappingTree } =
    useDataMapper();

  // `structuralMappingTree` is the snapshot of `mappingTree` at the last structural change.
  // It is stable across value-only updates (e.g. typing in an XPath field), so `createTree`
  // is only called when nodes are actually added, removed, or moved — not on every keystroke.
  const targetBodyNodeData = useMemo(
    () => new TargetDocumentNodeData(targetBodyDocument, structuralMappingTree, targetRenderIndex),
    [targetBodyDocument, structuralMappingTree, targetRenderIndex],
  );
  const targetBodyTree = useSyncExternalStore(
    useDocumentTreeStore.subscribe,
    useCallback(() => TreeUIService.getTree(targetBodyNodeData.id), [targetBodyNodeData.id]),
  );
  useEffect(() => {
    TreeUIService.createTree(targetBodyNodeData);
  }, [targetBodyNodeData]);

  // Optimize: Select only the expansion state for this document
  const documentExpansionState = useDocumentTreeStore((state) => state.expansionState[targetBodyNodeData.id] || {});
  const { syncConnectionPorts, virtuosoComponents } = useConnectionPortSync(targetBodyNodeData.id);

  // Flatten tree based on expansion state
  const flattenedNodes = useMemo(() => {
    if (!targetBodyTree) return [];
    return targetBodyTree.flatten(documentExpansionState);
  }, [targetBodyTree, documentExpansionState]);

  usePublishDocumentRowPaths(targetBodyNodeData.id, flattenedNodes);

  // Recalculate connection ports when flattened nodes change (expand/collapse)
  // Also sync when mappingTree changes (new mappings added/removed)
  useEffect(() => {
    syncConnectionPorts();
  }, [flattenedNodes.length, mappingTree, syncConnectionPorts]);

  const hasSchema = !targetBodyNodeData.isPrimitive;
  const hasTreeContent = (targetBodyTree?.contentRoots.length ?? 0) > 0;
  const shouldRenderTree = hasSchema || hasTreeContent;

  const handleUpdate = useCallback(() => {
    refreshMappingTree();
  }, [refreshMappingTree]);

  const handleStructuralUpdate = useCallback(() => {
    refreshMappingTree({ structural: true });
  }, [refreshMappingTree]);

  // Get expression item for primitive target body (if it has a mapping)
  const expressionItem = useMemo(() => {
    if (!targetBodyNodeData.isPrimitive) return null;
    return VisualizationService.getExpressionItemForNode(targetBodyNodeData);
  }, [targetBodyNodeData]);

  // Edge markers for virtual scroll connection ports
  const edgeMarkers = useMemo(
    () => [
      <EdgeMarkerPort key="edge-top" documentNodeId={targetBodyNodeData.id} isSource={false} edge="top" />,
      <EdgeMarkerPort key="edge-bottom" documentNodeId={targetBodyNodeData.id} isSource={false} edge="bottom" />,
    ],
    [targetBodyNodeData.id],
  );

  const rowKeys = useMemo(() => getTargetRowKeys(flattenedNodes), [flattenedNodes]);
  const computeItemKey = useCallback((index: number) => rowKeys[index], [rowKeys]);

  const renderTargetItem = useCallback(
    (index: number) => {
      const flattenedNode = flattenedNodes[index];
      return (
        <TargetDocumentNodeWithContextMenu
          key={rowKeys[index]}
          treeNode={flattenedNode.treeNode}
          documentNodeId={targetBodyNodeData.id}
          rank={flattenedNode.depth + 1}
        />
      );
    },
    [flattenedNodes, rowKeys, targetBodyNodeData.id],
  );

  // Actions for target body document
  const documentActions = useMemo(() => {
    const actions = [...edgeMarkers];
    const allowedActions = new Set(MappingActionRegistryService.getAllowedActions(targetBodyNodeData));

    // XPath actions for primitive target body with mapping
    if (expressionItem) {
      actions.push(
        <XPathInputAction
          key="xpath-input"
          nodeData={targetBodyNodeData}
          mapping={expressionItem}
          onUpdate={handleUpdate}
        />,
        <XPathEditorAction
          key="xpath-editor"
          nodeData={targetBodyNodeData}
          mapping={expressionItem}
          onUpdate={handleUpdate}
        />,
      );
    }

    // Condition menu (kebab menu) before delete
    if (allowedActions.has(MappingActionKind.ContextMenu)) {
      actions.push(
        <MappingContextMenuAction
          key="condition-menu"
          nodeData={targetBodyNodeData}
          onUpdate={handleStructuralUpdate}
        />,
      );
    }

    // Delete action comes last (bin icon at the end)
    if (expressionItem && allowedActions.has(MappingActionKind.Delete)) {
      actions.push(
        <DeleteMappingItemAction
          key="delete-mapping"
          nodeData={targetBodyNodeData}
          onDelete={handleStructuralUpdate}
        />,
      );
    }

    return actions;
  }, [edgeMarkers, expressionItem, targetBodyNodeData, handleUpdate, handleStructuralUpdate]);

  return (
    <div id="panel-target" className="target-panel">
      <ExpansionPanels lastPanelId="target-body">
        <ExpansionPanel
          id="target-body"
          defaultExpanded={shouldRenderTree}
          defaultHeight={shouldRenderTree ? TARGET_PANEL_DEFAULT_HEIGHT : PANEL_COLLAPSED_HEIGHT}
          minHeight={TARGET_PANEL_MIN_HEIGHT}
          collapsible={false}
          summary={
            <DocumentHeader
              header={
                <span className="panel-header-text">
                  <Label>Target</Label> Body
                </span>
              }
              document={targetBodyDocument}
              documentType={DocumentType.TARGET_BODY}
              isReadOnly={false}
              additionalActions={documentActions}
              enableDnD={!hasSchema}
              nodeData={targetBodyNodeData}
              showSettingsButton
            />
          }
          onLayoutChange={syncConnectionPorts}
        >
          {shouldRenderTree && targetBodyTree && (
            <Virtuoso
              totalCount={flattenedNodes.length}
              components={virtuosoComponents}
              itemContent={renderTargetItem}
              computeItemKey={computeItemKey}
              overscan={VIRTUOSO_OVERSCAN}
              totalListHeightChanged={syncConnectionPorts}
            />
          )}
        </ExpansionPanel>
      </ExpansionPanels>
    </div>
  );
};
