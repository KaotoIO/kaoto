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
import { action, Point, useVisualizationController } from '@patternfly/react-topology';
import { comparer, reaction } from 'mobx';
import { useEffect, useRef } from 'react';

import { panNodeIntoView } from '../utils/pan-node-into-view';

interface Size {
  width: number;
  height: number;
}

const isSameSize = (a: Size, b: Size): boolean => a.width === b.width && a.height === b.height;

/**
 * Keeps the graph in view when its container is resized, e.g. when VS Code opens the source code to the
 * side, which makes the webview narrower.
 *
 * - Nothing selected: the visible center is kept fixed, so a centered graph stays centered.
 * - One node selected: the graph is panned just enough to keep that node in view, even when zoomed in.
 *
 * Only resizes coming from outside the canvas are handled. When the graph area changes but the whole canvas
 * (`getCanvasSize`, which includes the side bar) keeps its size, the change comes from the side bar opening,
 * closing or being dragged, and the graph is left in place: selecting a node already pans it into view, and
 * re-centering when the side bar closes would push the graph sideways on every select/deselect.
 *
 * The shift follows the size change of the whole canvas, not of the graph area: the graph area is measured with a
 * delay, so one measurement can hold both a side bar change and a resize from outside, and only the latter
 * should move the graph. The side bar has a fixed width, so on a plain resize from outside both changes match.
 *
 * Zero-sized measurements (hidden container) are ignored and the last non-zero size is used as reference.
 *
 * @param selectedIds the ids of the selected nodes
 * @param getCanvasSize returns the size of the whole canvas, or `undefined` when it is not rendered; when it
 * cannot be measured, every resize is handled as coming from outside
 */
export const useKeepCenterOnResize = (selectedIds: string[], getCanvasSize: () => Size | undefined): void => {
  const controller = useVisualizationController();
  const selectedIdsRef = useRef(selectedIds);
  const getCanvasSizeRef = useRef(getCanvasSize);

  useEffect(() => {
    selectedIdsRef.current = selectedIds;
    getCanvasSizeRef.current = getCanvasSize;
  }, [selectedIds, getCanvasSize]);

  useEffect(() => {
    let previous: Size | undefined;
    let previousCanvas: Size | undefined;

    return reaction(
      (): Size | undefined => {
        if (!controller.hasGraph()) return undefined;
        const { width, height } = controller.getGraph().getDimensions();
        return { width, height };
      },
      action((current: Size | undefined) => {
        if (!current || current.width === 0 || current.height === 0) return;

        const graph = controller.getGraph();
        const selection = selectedIdsRef.current;
        const canvas = getCanvasSizeRef.current();
        const isInnerResize = !!canvas && !!previousCanvas && isSameSize(canvas, previousCanvas);

        if (previous && !isInnerResize) {
          if (selection.length === 0) {
            const [from, to] = canvas && previousCanvas ? [previousCanvas, canvas] : [previous, current];
            const { x, y } = graph.getPosition();
            graph.setPosition(new Point(x + (to.width - from.width) / 2, y + (to.height - from.height) / 2));
          } else if (selection.length === 1) {
            const graphNode = controller.getNodeById(selection[0]);
            if (graphNode) {
              panNodeIntoView(graph, graphNode);
            }
          }
        }

        previous = current;
        previousCanvas = canvas;
      }),
      { fireImmediately: true, equals: comparer.structural },
    );
  }, [controller]);
};
