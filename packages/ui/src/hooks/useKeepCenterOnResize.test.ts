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
import { action, Dimensions, Point, Rect, Visualization, VisualizationProvider } from '@patternfly/react-topology';
import { act, renderHook } from '@testing-library/react';
import { createElement, PropsWithChildren } from 'react';

import { useKeepCenterOnResize } from './useKeepCenterOnResize';

const NODE_ID = 'scope|timer-1';

/**
 * Creates a real topology controller with a graph of the given initial size, at position (100, 50).
 * The whole canvas is the graph plus a fixed margin, so `resize` changes both, like a resize from outside.
 */
function makeController(initialSize?: { width: number; height: number }) {
  let canvasSize = initialSize ? { width: initialSize.width + 100, height: initialSize.height + 100 } : undefined;
  const getCanvasSize = () => canvasSize;

  const controller = new Visualization();
  controller.fromModel({ graph: { id: 'graph', type: 'graph' }, nodes: [{ id: NODE_ID, type: 'node' }] });
  const graph = controller.getGraph();
  const panIntoView = vi.spyOn(graph, 'panIntoView').mockImplementation(() => {});

  act(
    action(() => {
      graph.setPosition(new Point(100, 50));
      if (initialSize) {
        graph.setDimensions(new Dimensions(initialSize.width, initialSize.height));
      }
    }),
  );

  /** Resizes only the graph area, like the side bar opening or closing */
  const resizeInside = (width: number, height: number) => {
    act(
      action(() => {
        graph.setDimensions(new Dimensions(width, height));
      }),
    );
  };

  /** Resizes the whole canvas, like VS Code opening the source code to the side */
  const resize = (width: number, height: number) => {
    canvasSize = { width: width + 100, height: height + 100 };
    resizeInside(width, height);
  };

  /** Sets the whole canvas and the graph area to unrelated sizes, like two changes landing in one measurement */
  const resizeBoth = (canvas: { width: number; height: number }, graphArea: { width: number; height: number }) => {
    canvasSize = canvas;
    resizeInside(graphArea.width, graphArea.height);
  };

  return { controller, getCanvasSize, graph, panIntoView, resize, resizeBoth, resizeInside };
}

function renderKeepCenter(
  { controller, getCanvasSize }: Pick<ReturnType<typeof makeController>, 'controller' | 'getCanvasSize'>,
  selectedIds: () => string[],
) {
  const wrapper = ({ children }: PropsWithChildren) => createElement(VisualizationProvider, { controller }, children);

  return renderHook(
    () => {
      useKeepCenterOnResize(selectedIds(), getCanvasSize);
    },
    { wrapper },
  );
}

describe('useKeepCenterOnResize', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('nothing selected', () => {
    it('does not move the graph when the hook is mounted', () => {
      const { controller, getCanvasSize, graph } = makeController({ width: 1000, height: 800 });

      renderKeepCenter({ controller, getCanvasSize }, () => []);

      expect(graph.getPosition()).toEqual(new Point(100, 50));
    });

    it('does not move the graph on the first measurement (from 0x0)', () => {
      const { controller, getCanvasSize, graph, resize } = makeController();
      renderKeepCenter({ controller, getCanvasSize }, () => []);

      resize(1000, 800);

      expect(graph.getPosition()).toEqual(new Point(100, 50));
    });

    it('shifts the graph by half of the width change when the container is narrowed', () => {
      const { controller, getCanvasSize, graph, resize } = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller, getCanvasSize }, () => []);

      resize(600, 800);

      expect(graph.getPosition()).toEqual(new Point(-100, 50));
    });

    it('shifts the graph by half of the height change when the container height changes', () => {
      const { controller, getCanvasSize, graph, resize } = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller, getCanvasSize }, () => []);

      resize(1000, 600);

      expect(graph.getPosition()).toEqual(new Point(100, -50));
    });

    it('restores the original position when the container goes back to its original size', () => {
      const { controller, getCanvasSize, graph, resize } = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller, getCanvasSize }, () => []);

      resize(600, 700);
      resize(1000, 800);

      expect(graph.getPosition()).toEqual(new Point(100, 50));
    });

    it('does not change the scale', () => {
      const { controller, getCanvasSize, graph, resize } = makeController({ width: 1000, height: 800 });
      act(
        action(() => {
          graph.setScale(0.5);
        }),
      );
      renderKeepCenter({ controller, getCanvasSize }, () => []);

      resize(600, 800);

      expect(graph.getScale()).toBe(0.5);
    });

    it('ignores zero-sized measurements and uses the last non-zero size as reference', () => {
      const { controller, getCanvasSize, graph, resize } = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller, getCanvasSize }, () => []);

      resize(0, 0);
      expect(graph.getPosition()).toEqual(new Point(100, 50));

      resize(600, 800);
      expect(graph.getPosition()).toEqual(new Point(-100, 50));
    });

    it('does not call panIntoView', () => {
      const { controller, getCanvasSize, panIntoView, resize } = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller, getCanvasSize }, () => []);

      resize(600, 800);

      expect(panIntoView).not.toHaveBeenCalled();
    });
  });

  describe('one node selected', () => {
    it('pans the selected node into view without shifting the graph', () => {
      const { controller, getCanvasSize, graph, panIntoView, resize } = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller, getCanvasSize }, () => [NODE_ID]);

      resize(600, 800);

      expect(graph.getPosition()).toEqual(new Point(100, 50));
      expect(panIntoView).toHaveBeenCalledWith(controller.getNodeById(NODE_ID), { offset: 150, minimumVisible: 100 });
    });

    it('keeps a zoomed-in selected node inside the narrower viewport', () => {
      const { controller, getCanvasSize, graph, panIntoView, resize } = makeController({ width: 1000, height: 668 });
      panIntoView.mockRestore();
      const node = controller.getNodeById(NODE_ID)!;
      act(
        action(() => {
          node.setBounds(new Rect(200, 100, 90, 75));
          graph.setScale(4);
          graph.setPosition(new Point(-400, 0));
        }),
      );
      renderKeepCenter({ controller, getCanvasSize }, () => [NODE_ID]);

      // Node on screen at 400..760, beyond the right edge once the viewport is 538px wide
      resize(538, 668);

      const { x } = graph.getPosition();
      const left = 200 * 4 + x;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + 90 * 4).toBeLessThanOrEqual(538);
    });

    it('does not pan when the selected node does not exist', () => {
      const { controller, getCanvasSize, panIntoView, resize } = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller, getCanvasSize }, () => ['scope|unknown']);

      resize(600, 800);

      expect(panIntoView).not.toHaveBeenCalled();
    });

    it('does not pan on the first measurement', () => {
      const { controller, getCanvasSize, panIntoView, resize } = makeController();
      renderKeepCenter({ controller, getCanvasSize }, () => [NODE_ID]);

      resize(1000, 800);

      expect(panIntoView).not.toHaveBeenCalled();
    });
  });

  describe('multiple nodes selected', () => {
    it('neither shifts nor pans the graph', () => {
      const { controller, getCanvasSize, graph, panIntoView, resize } = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller, getCanvasSize }, () => [NODE_ID, 'scope|timer-2']);

      resize(600, 800);

      expect(graph.getPosition()).toEqual(new Point(100, 50));
      expect(panIntoView).not.toHaveBeenCalled();
    });
  });

  describe('resizes from inside the canvas (side bar opening, closing or being dragged)', () => {
    function renderWithSelection(setup: ReturnType<typeof makeController>) {
      let ids: string[] = [];
      const { rerender } = renderKeepCenter(setup, () => ids);
      const select = (selectedIds: string[]) => {
        ids = selectedIds;
        rerender();
      };
      return { select };
    }

    it('neither shifts nor pans the graph when the sidebar opens (the selection pan handles it)', () => {
      const setup = makeController({ width: 1000, height: 800 });
      const { select } = renderWithSelection(setup);

      select([NODE_ID]);
      setup.resizeInside(500, 800);

      expect(setup.graph.getPosition()).toEqual(new Point(100, 50));
      expect(setup.panIntoView).not.toHaveBeenCalled();
    });

    it('does not shift the graph when the sidebar closes', () => {
      const setup = makeController({ width: 1000, height: 800 });
      const { select } = renderWithSelection(setup);

      select([NODE_ID]);
      setup.resizeInside(500, 800);
      select([]);
      setup.resizeInside(1000, 800);

      expect(setup.graph.getPosition()).toEqual(new Point(100, 50));
    });

    it('does not push the graph sideways on repeated select/deselect cycles', () => {
      const setup = makeController({ width: 1000, height: 800 });
      const { select } = renderWithSelection(setup);

      for (let i = 0; i < 3; i++) {
        select([NODE_ID]);
        setup.resizeInside(500, 800);
        select([]);
        setup.resizeInside(1000, 800);
      }

      expect(setup.graph.getPosition()).toEqual(new Point(100, 50));
    });

    it('does not pan the selected node while the sidebar is dragged', () => {
      const setup = makeController({ width: 1000, height: 800 });
      renderKeepCenter(setup, () => [NODE_ID]);

      setup.resizeInside(600, 800);

      expect(setup.panIntoView).not.toHaveBeenCalled();
    });

    it('centers the graph on a resize from outside after the sidebar is closed', () => {
      const setup = makeController({ width: 1000, height: 800 });
      const { select } = renderWithSelection(setup);

      select([NODE_ID]);
      setup.resizeInside(500, 800);
      select([]);
      setup.resizeInside(1000, 800); // sidebar closes → no shift
      setup.resize(600, 800); // from outside → center: 100 + (600 - 1000) / 2 = -100

      expect(setup.graph.getPosition()).toEqual(new Point(-100, 50));
    });

    it('centers after a resize from outside when the sidebar overlays the canvas (no resize on toggle)', () => {
      // Narrow viewport: sidebar opens/closes as an overlay, not pushing the canvas.
      // Sequence: select (overlay, no resize) → resize from outside → deselect (no resize) → resize from outside.
      const setup = makeController({ width: 1000, height: 800 });
      const { select } = renderWithSelection(setup);

      select([NODE_ID]);
      setup.resize(500, 800); // while selected → panIntoView (position unchanged, mocked)
      expect(setup.panIntoView).toHaveBeenCalledTimes(1);

      select([]);
      setup.resize(800, 800); // after deselect → center: 100 + (800 - 500) / 2 = 250

      expect(setup.graph.getPosition()).toEqual(new Point(250, 50));
    });

    it('only shifts the graph by the resize from outside when the side bar closes in the same measurement', () => {
      // The graph area is measured with a delay, so the side bar closing (+500 px wide) and the container getting
      // 100 px shorter can arrive together. The canvas width did not change, so there is no horizontal shift.
      const setup = makeController({ width: 1000, height: 800 });
      const { select } = renderWithSelection(setup);

      select([NODE_ID]);
      setup.resizeInside(500, 800); // side bar opens
      select([]);
      setup.resizeBoth({ width: 1100, height: 800 }, { width: 1000, height: 700 });

      // 50 + (800 - 900) / 2
      expect(setup.graph.getPosition()).toEqual(new Point(100, 0));
    });

    it('handles every resize as coming from outside when the canvas cannot be measured', () => {
      const setup = makeController({ width: 1000, height: 800 });
      renderKeepCenter({ controller: setup.controller, getCanvasSize: () => undefined }, () => []);

      setup.resizeInside(600, 800);

      expect(setup.graph.getPosition()).toEqual(new Point(-100, 50));
    });
  });

  it('waits for the controller to have a graph', () => {
    const controller = new Visualization();
    renderKeepCenter({ controller, getCanvasSize: () => undefined }, () => []);

    act(() => {
      controller.fromModel({ graph: { id: 'graph', type: 'graph' } });
    });
    const graph = controller.getGraph();
    act(
      action(() => {
        graph.setPosition(new Point(100, 50));
        graph.setDimensions(new Dimensions(1000, 800));
      }),
    );
    act(
      action(() => {
        graph.setDimensions(new Dimensions(600, 800));
      }),
    );

    expect(graph.getPosition()).toEqual(new Point(-100, 50));
  });

  it('stops reacting to size changes after unmount', () => {
    const { controller, getCanvasSize, graph, resize } = makeController({ width: 1000, height: 800 });
    const { unmount } = renderKeepCenter({ controller, getCanvasSize }, () => []);

    unmount();
    resize(600, 800);

    expect(graph.getPosition()).toEqual(new Point(100, 50));
  });

  describe('switching pages (the controller and its graph outlive the canvas)', () => {
    it('does not shift the graph when the new page gives the graph a different size', () => {
      // Design → Topology: the Topology page has no flows toolbar, so its graph area is 98px taller
      const { controller, getCanvasSize, graph, resizeInside } = makeController({ width: 1000, height: 668 });
      const design = renderKeepCenter({ controller, getCanvasSize }, () => []);
      design.unmount();

      // The new canvas is already laid out on mount, while the graph still has the size of the previous page
      renderKeepCenter({ controller, getCanvasSize: () => ({ width: 1100, height: 866 }) }, () => []);
      resizeInside(1000, 766);

      expect(graph.getPosition()).toEqual(new Point(100, 50));
    });

    it('does not shift the graph on repeated round trips', () => {
      const { controller, getCanvasSize, graph, resizeInside } = makeController({ width: 1000, height: 668 });
      const topologyCanvas = () => ({ width: 1100, height: 866 });

      for (let i = 0; i < 3; i++) {
        const topology = renderKeepCenter({ controller, getCanvasSize: topologyCanvas }, () => []);
        resizeInside(1000, 766);
        expect(graph.getPosition()).toEqual(new Point(100, 50));
        topology.unmount();

        const design = renderKeepCenter({ controller, getCanvasSize }, () => []);
        resizeInside(1000, 668);
        design.unmount();
      }

      expect(graph.getPosition()).toEqual(new Point(100, 50));
    });
  });
});
