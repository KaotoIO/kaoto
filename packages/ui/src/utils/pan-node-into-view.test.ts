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
import { action, Dimensions, Point, Visualization } from '@patternfly/react-topology';

import { panNodeIntoView } from './pan-node-into-view';

const NODE_ID = 'scope|timer-1';

/**
 * Creates a graph showing a 90x75 node at the given graph x, in a viewport 668px high (538px wide by default,
 * as with the side bar open), spying on the real panIntoView, and returns the node's bounds on screen
 */
function makeGraph({ scale, x, viewWidth = 538 }: { scale: number; x: number; viewWidth?: number }) {
  const controller = new Visualization();
  controller.fromModel({
    graph: { id: 'graph', type: 'graph' },
    nodes: [{ id: NODE_ID, type: 'node', x, y: 100, width: 90, height: 75 }],
  });
  const graph = controller.getGraph();
  const node = controller.getNodeById(NODE_ID)!;
  action(() => {
    graph.setDimensions(new Dimensions(viewWidth, 668));
    graph.setScale(scale);
    graph.setPosition(new Point(0, 0));
  })();
  const panIntoView = vi.spyOn(graph, 'panIntoView');

  const pan = () => {
    action(() => {
      panNodeIntoView(graph, node);
    })();
  };

  const screenBounds = () => {
    const { x: viewX, y: viewY } = graph.getPosition();
    return node.getBounds().clone().scale(scale).translate(viewX, viewY);
  };

  return { node, pan, panIntoView, screenBounds };
}

describe('panNodeIntoView', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the usual offset at the default zoom when the node fits at that offset', () => {
    // 300 - 90 = 210 px of room, more than the 150 offset
    const { node, pan, panIntoView } = makeGraph({ scale: 1, x: 400, viewWidth: 300 });

    pan();

    expect(panIntoView).toHaveBeenCalledWith(node, { offset: 150, minimumVisible: 100 });
  });

  it('centers the node at the default zoom when the usual offset would cross the opposite edge', () => {
    // 200 - 90 = 110 px of room, less than the 150 offset: half of it on each side
    const { node, pan, panIntoView, screenBounds } = makeGraph({ scale: 1, x: 400, viewWidth: 200 });

    pan();

    expect(panIntoView).toHaveBeenCalledWith(node, { offset: 55, minimumVisible: 100 });
    const bounds = screenBounds();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(200);
  });

  it('keeps the usual offset in graph units when zoomed out', () => {
    const { node, pan, panIntoView } = makeGraph({ scale: 0.5, x: 2000, viewWidth: 1000 });

    pan();

    expect(panIntoView).toHaveBeenCalledWith(node, { offset: 150, minimumVisible: 100 });
  });

  it.each([
    ['beyond the right edge', 200],
    ['beyond the left edge', -200],
  ])('keeps a node %s inside the viewport when zoomed in', (_edge, x) => {
    const { pan, screenBounds } = makeGraph({ scale: 4, x });

    pan();

    const bounds = screenBounds();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(538);
  });

  it('does not use a negative offset when the node is wider than the viewport', () => {
    const { node, pan, panIntoView } = makeGraph({ scale: 4, x: 200, viewWidth: 300 });

    pan();

    expect(panIntoView).toHaveBeenCalledWith(node, { offset: 0, minimumVisible: 100 });
  });
});
