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
import { action, Dimensions, Model, Point, Visualization, VisualizationProvider } from '@patternfly/react-topology';
import { act, renderHook } from '@testing-library/react';
import { createElement, PropsWithChildren } from 'react';

import { useSelectedNodePanIntoView } from './useSelectedNodePanIntoView';

/** Creates a real topology controller holding the given nodes, spying on the graph's panIntoView */
function makeController(nodeFound = true) {
  const nodes: Model['nodes'] = nodeFound ? [{ id: 'scope|timer-1', type: 'node' }] : [];
  const controller = new Visualization();
  controller.fromModel({ graph: { id: 'graph', type: 'graph' }, nodes });
  action(() => {
    controller.getGraph().setDimensions(new Dimensions(1000, 800));
  })();
  const panIntoView = vi.spyOn(controller.getGraph(), 'panIntoView').mockImplementation(() => {});

  return { panIntoView, controller };
}

/**
 * Creates a controller showing a 90x75 node at the given graph x, in a 538x668 viewport (side bar open),
 * and returns the node's bounds on screen
 */
function makeZoomedController({ scale, x }: { scale: number; x: number }) {
  const controller = new Visualization();
  controller.fromModel({
    graph: { id: 'graph', type: 'graph' },
    nodes: [{ id: 'scope|timer-1', type: 'node', x, y: 100, width: 90, height: 75 }],
  });
  const graph = controller.getGraph();
  action(() => {
    graph.setDimensions(new Dimensions(538, 668));
    graph.setScale(scale);
    graph.setPosition(new Point(0, 0));
  })();
  const screenBounds = () => {
    const { x: viewX, y: viewY } = graph.getPosition();
    return controller.getNodeById('scope|timer-1')!.getBounds().clone().scale(scale).translate(viewX, viewY);
  };

  return { controller, screenBounds };
}

function renderPanIntoView(controller: Visualization, selectedIds: () => string[]) {
  const wrapper = ({ children }: PropsWithChildren) => createElement(VisualizationProvider, { controller }, children);

  return renderHook(
    () => {
      useSelectedNodePanIntoView(selectedIds());
    },
    { wrapper },
  );
}

describe('useSelectedNodePanIntoView', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not call panIntoView when selectedIds is empty', async () => {
    const { panIntoView, controller } = makeController();

    renderPanIntoView(controller, () => []);
    await act(async () => {
      vi.runAllTimers();
    });

    expect(panIntoView).not.toHaveBeenCalled();
  });

  it('does not call panIntoView when selectedIds has more than one element', async () => {
    const { panIntoView, controller } = makeController();

    renderPanIntoView(controller, () => ['scope|timer-1', 'scope|timer-2']);
    await act(async () => {
      vi.runAllTimers();
    });

    expect(panIntoView).not.toHaveBeenCalled();
  });

  it('does not call panIntoView when node is not found', async () => {
    const { panIntoView, controller } = makeController(false);

    renderPanIntoView(controller, () => ['scope|unknown']);
    await act(async () => {
      vi.runAllTimers();
    });

    expect(panIntoView).not.toHaveBeenCalled();
  });

  it('calls panIntoView with correct options after the timeout fires', async () => {
    const { panIntoView, controller } = makeController(true);

    renderPanIntoView(controller, () => ['scope|timer-1']);
    await act(async () => {
      vi.runAllTimers();
    });

    expect(panIntoView).toHaveBeenCalledWith(controller.getNodeById('scope|timer-1'), {
      offset: 150,
      minimumVisible: 100,
    });
    expect(panIntoView).toHaveBeenCalledWith(expect.objectContaining({ id: 'scope|timer-1' }), {
      offset: 150,
      minimumVisible: 100,
    });
  });

  it('cancels the timeout when selectedIds changes before it fires', async () => {
    const { panIntoView, controller } = makeController(true);

    let ids = ['scope|timer-1'];
    const { rerender } = renderPanIntoView(controller, () => ids);

    // Change selection before 500ms elapses
    ids = [];
    rerender();
    await act(async () => {
      vi.runAllTimers();
    });

    expect(panIntoView).not.toHaveBeenCalled();
  });

  it('keeps a zoomed-in node inside the viewport', async () => {
    const { controller, screenBounds } = makeZoomedController({ scale: 4, x: 200 });

    renderPanIntoView(controller, () => ['scope|timer-1']);
    await act(async () => {
      vi.runAllTimers();
    });

    const bounds = screenBounds();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(538);
  });
});
