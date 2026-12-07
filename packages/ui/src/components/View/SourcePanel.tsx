import './SourcePanel.scss';

import { Label } from '@patternfly/react-core';
import { FunctionComponent, useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { Virtuoso } from 'react-virtuoso';

import { useConnectionPortSync } from '../../hooks/useConnectionPortSync.hook';
import { useDataMapper } from '../../hooks/useDataMapper';
import { usePublishDocumentRowPaths } from '../../hooks/usePublishDocumentRowPaths.hook';
import { DocumentType } from '../../models/datamapper/document';
import { DocumentNodeData } from '../../models/datamapper/visualization';
import { TreeUIService } from '../../services/visualization/tree-ui.service';
import { useDocumentTreeStore } from '../../store/document-tree.store';
import { DocumentHeader } from '../Document/BaseDocument';
import { EdgeMarkerPort } from '../Document/EdgeMarkerPort';
import { ParametersSection } from '../Document/Parameters';
import { SourceDocumentNodeWithContextMenu } from '../Document/SourceDocumentNode';
import { VariablesSection } from '../Document/Variables';
import { ExpansionPanel } from '../ExpansionPanels/ExpansionPanel';
import { ExpansionPanels } from '../ExpansionPanels/ExpansionPanels';
import {
  PANEL_COLLAPSED_HEIGHT,
  PANEL_DEFAULT_HEIGHT,
  PANEL_MIN_HEIGHT,
  VIRTUOSO_OVERSCAN,
} from '../ExpansionPanels/panel-dimensions';

type SourcePanelProps = {
  isReadOnly?: boolean;
  actionItems?: React.ReactNode[];
};

export const SourcePanel: FunctionComponent<SourcePanelProps> = ({ isReadOnly = false, actionItems }) => {
  const { sourceBodyDocument } = useDataMapper();

  // Create tree for source body
  const sourceBodyNodeData = useMemo(() => new DocumentNodeData(sourceBodyDocument), [sourceBodyDocument]);
  const sourceBodyTree = useSyncExternalStore(
    useDocumentTreeStore.subscribe,
    useCallback(() => TreeUIService.getTree(sourceBodyNodeData.id), [sourceBodyNodeData.id]),
  );
  useEffect(() => {
    TreeUIService.createTree(sourceBodyNodeData);
  }, [sourceBodyNodeData]);

  // Optimize: Select only the expansion state for this document
  const documentExpansionState = useDocumentTreeStore((state) => state.expansionState[sourceBodyNodeData.id] || {});
  const { syncConnectionPorts, virtuosoComponents } = useConnectionPortSync(sourceBodyNodeData.id);

  // Flatten tree based on expansion state
  const flattenedNodes = useMemo(() => {
    if (!sourceBodyTree) return [];
    return sourceBodyTree.flatten(documentExpansionState);
  }, [sourceBodyTree, documentExpansionState]);

  usePublishDocumentRowPaths(sourceBodyNodeData.id, flattenedNodes);

  // Recalculate connection ports when flattened nodes change (expand/collapse) or the tree is rebuilt, for example
  // when a schema is attached again: its fields get new IDs, so the node paths change while the node count may not
  useEffect(() => {
    syncConnectionPorts();
  }, [flattenedNodes.length, sourceBodyTree, syncConnectionPorts]);

  const renderSourceItem = useCallback(
    (index: number) => {
      const flattenedNode = flattenedNodes[index];
      return (
        <SourceDocumentNodeWithContextMenu
          key={flattenedNode.path}
          treeNode={flattenedNode.treeNode}
          documentNodeId={sourceBodyNodeData.id}
          isReadOnly={isReadOnly}
          rank={flattenedNode.depth + 1}
        />
      );
    },
    [flattenedNodes, sourceBodyNodeData.id, isReadOnly],
  );

  // Check if body has schema (similar to parameter logic)
  const hasSchema = !sourceBodyNodeData.isPrimitive;

  // Edge markers for virtual scroll connection ports
  const edgeMarkers = useMemo(
    () => [
      <EdgeMarkerPort key="edge-top" documentNodeId={sourceBodyNodeData.id} isSource edge="top" />,
      <EdgeMarkerPort key="edge-bottom" documentNodeId={sourceBodyNodeData.id} isSource edge="bottom" />,
    ],
    [sourceBodyNodeData.id],
  );

  return (
    <div id="panel-source" className="source-panel">
      <ExpansionPanels firstPanelId="variables" lastPanelId="source-body">
        {/* Variables section - xsl:variable items as draggable source references */}
        <VariablesSection isReadOnly={isReadOnly} onLayoutChange={syncConnectionPorts} actionItems={actionItems} />

        {/* Parameters section - self-contained component that manages all parameter state */}
        <ParametersSection isReadOnly={isReadOnly} onLayoutChange={syncConnectionPorts} />

        {/* Source Body - behaves like parameters: collapsed when no schema */}
        <ExpansionPanel
          id="source-body"
          key="source-body"
          defaultExpanded={hasSchema}
          defaultHeight={hasSchema ? PANEL_DEFAULT_HEIGHT : PANEL_COLLAPSED_HEIGHT}
          minHeight={PANEL_MIN_HEIGHT}
          summary={
            <DocumentHeader
              header={
                <span className="panel-header-text">
                  <Label>Source</Label> Body
                </span>
              }
              document={sourceBodyDocument}
              documentType={DocumentType.SOURCE_BODY}
              isReadOnly={isReadOnly}
              enableDnD={false}
              additionalActions={edgeMarkers}
            />
          }
          onLayoutChange={syncConnectionPorts}
        >
          {/* Only render children if body has schema */}
          {hasSchema && sourceBodyTree && (
            <Virtuoso
              totalCount={flattenedNodes.length}
              components={virtuosoComponents}
              itemContent={renderSourceItem}
              overscan={VIRTUOSO_OVERSCAN}
              totalListHeightChanged={syncConnectionPorts}
            />
          )}
        </ExpansionPanel>
      </ExpansionPanels>
    </div>
  );
};
