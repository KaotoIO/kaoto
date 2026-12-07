/*
    Copyright (C) 2026 Red Hat, Inc.

    Licensed under the Apache License, Version 2.0 (the "License");
    you may not use this file except in compliance with the License.
    You may obtain a copy of the License at

            http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing, software
    distributed under the License is distributed on an "AS IS" BASIS,
    WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
    See the License for the specific language governing permissions and
    limitations under the License.
*/
import { useVisualizationController } from '@patternfly/react-topology';
import { useEffect, useRef, useState } from 'react';

import { IVisualizationNode } from '../models/visualization/base-visual-entity';

/**
 * Resolves the selected IVisualizationNode from the topology controller.
 *
 * Returns the vizNode when exactly one id is selected and the controller
 * can resolve it. Returns undefined for empty selection, multi-selection,
 * or when the id does not match any node in the controller.
 *
 * While the same node is resolved again after a redraw, the previous one is kept, so what shows it stays mounted.
 */
export const useSelectedVizNode = (selectedIds: string[]): IVisualizationNode | undefined => {
  const controller = useVisualizationController();
  const [selectedVizNode, setSelectedVizNode] = useState<IVisualizationNode | undefined>(undefined);
  /** The id of the selection the current `selectedVizNode` was resolved for */
  const resolvedIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    let isCancelled = false;

    const selectVizNode = async () => {
      const selectedId = selectedIds.length === 1 ? selectedIds[0] : undefined;

      if (selectedId === undefined || selectedId !== resolvedIdRef.current) {
        resolvedIdRef.current = undefined;
        setSelectedVizNode(undefined);
      }

      if (selectedId === undefined) {
        return;
      }

      const graphNode = controller.getNodeById(selectedId);
      const vizNode = graphNode?.getData()?.vizNode as IVisualizationNode | undefined;

      if (!vizNode) {
        resolvedIdRef.current = undefined;
        setSelectedVizNode(undefined);
        return;
      }

      try {
        await vizNode.fetchSchema();

        if (!isCancelled) {
          resolvedIdRef.current = selectedId;
          setSelectedVizNode(vizNode);
        }
      } catch (error) {
        if (!isCancelled) {
          resolvedIdRef.current = undefined;
          setSelectedVizNode(undefined);
          console.error('Failed to fetch schema for the selected node:', error);
        }
      }
    };

    void selectVizNode();

    return () => {
      isCancelled = true;
    };
  }, [selectedIds, controller]);

  return selectedVizNode;
};
