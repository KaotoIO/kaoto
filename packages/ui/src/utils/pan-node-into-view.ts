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
import { Graph, Node } from '@patternfly/react-topology';

/** Distance kept between the node and the canvas edge, in graph units (topology multiplies it by the scale) */
const PAN_OFFSET = 150;
const MINIMUM_VISIBLE = 100;

/**
 * Pans the graph so the node is in view, like `graph.panIntoView`, with an offset that always fits.
 *
 * `panIntoView` places the node `offset * scale` pixels away from the edge it was beyond. When zoomed in on a
 * narrow canvas (e.g. with the side bar open) that can be more than the viewport minus the node, and the node
 * ends up past the opposite edge. Only then is the offset reduced, to the one that centers the node, so it is not
 * left flush against the opposite edge with its label cut off.
 *
 * Must be called inside a MobX action.
 */
export const panNodeIntoView = (graph: Graph, node: Node): void => {
  const scale = graph.getScale();
  const { width: viewWidth, height: viewHeight } = graph.getDimensions();
  const { width: nodeWidth, height: nodeHeight } = node.getBounds();

  /** Room left around the node in the viewport, in screen pixels */
  const room = Math.min(viewWidth - nodeWidth * scale, viewHeight - nodeHeight * scale);
  const screenOffset = PAN_OFFSET * scale <= room ? PAN_OFFSET * scale : Math.max(0, room / 2);

  graph.panIntoView(node, { offset: screenOffset / scale, minimumVisible: MINIMUM_VISIBLE });
};
