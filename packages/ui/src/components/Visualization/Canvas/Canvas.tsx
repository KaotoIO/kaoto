import './Canvas.scss';

import { Catalog, FitToScreen, Network_2 as NetworkIcon, ZoomIn, ZoomOut } from '@carbon/icons-react';
import {
  action,
  createTopologyControlButtons,
  defaultControlButtonsOptions,
  Model,
  SELECTION_EVENT,
  SelectionEventListener,
  TopologyControlBar,
  TopologyControlButton,
  TopologyView,
  useEventListener,
  useVisualizationController,
  VisualizationSurface,
} from '@patternfly/react-topology';
import clsx from 'clsx';
import {
  FunctionComponent,
  PropsWithChildren,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { CatalogModalContext } from '../../../dynamic-catalog/catalog-modal.provider';
import { useKeepCenterOnResize, useLocalStorage, useSelectedNodePanIntoView, useSelectedVizNode } from '../../../hooks';
import { useArrowKeyNavigation } from '../../../hooks/use-arrow-key-navigation.hook';
import { LocalStorageKeys } from '../../../models';
import { CanvasLayoutDirection } from '../../../models/settings/settings.model';
import { SettingsContext } from '../../../providers/settings.provider';
import { getInitialLayout } from '../../../utils/get-initial-layout';
import useDeleteHotkey from '../Custom/hooks/delete-hotkey.hook';
import { CanvasOverlayContext, CanvasOverlaySource } from '../Overlay/use-canvas-overlays';
import { applyCollapseState } from './apply-collapse-state';
import { CanvasDefaults } from './canvas.defaults';
import { CanvasEdge, CanvasNode, LayoutType } from './canvas.models';
import { CanvasSideBar } from './CanvasSideBar';
import { MainCanvasContext } from './main-canvas.context';
import { consumeNodeSelection } from './node-selection-state';

interface CanvasProps {
  overlaySource?: CanvasOverlaySource;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  isModelResolving?: boolean;
  contextToolbar?: ReactNode;
  applyCollapseOnUpdate?: boolean;
  /**
   * Blocks every interaction with the graph, its control bar and its side panel, while the children stay usable. The
   * graph stays mounted, so it is back as it was when the block is lifted.
   */
  blocked?: boolean;
  /**
   * Turns the page-wide hotkeys of the canvas off (Delete and Backspace), for a host that keeps the canvas mounted
   * while it is not shown. The graph itself stays as it is.
   */
  hotkeysDisabled?: boolean;
}

const SETTLED_EMPTY_STATE = 'settledEmptyStateVisible';

interface CanvasState {
  [SETTLED_EMPTY_STATE]?: boolean;
}

const CANVAS_NODE_SELECTOR = 'g.custom-node, g.placeholder-node, g.custom-group';

/**
 * Finds the focusable canvas node by its topology id. The id includes the route scope,
 * so equal step paths in different routes resolve to their own node.
 */
const findCanvasNode = (nodeId: string): SVGGElement | null => {
  const wrapper = `[data-id="${CSS.escape(nodeId)}"]`;
  return document.querySelector<SVGGElement>(
    `${wrapper} > g.custom-node, ${wrapper} > g.placeholder-node, ${wrapper} > g.custom-group`,
  );
};

/** Size of the whole main canvas (toolbar, graph and side bar), which only changes when its container is resized */
const getCanvasMainSize = () => {
  const canvas = document.getElementById(CanvasDefaults.CANVAS_MAIN_ID);
  return canvas ? { width: canvas.clientWidth, height: canvas.clientHeight } : undefined;
};

export const Canvas: FunctionComponent<PropsWithChildren<CanvasProps>> = ({
  nodes,
  edges,
  overlaySource,
  isModelResolving = false,
  contextToolbar,
  applyCollapseOnUpdate = false,
  blocked = false,
  hotkeysDisabled = false,
  children,
}) => {
  const settingsAdapter = useContext(SettingsContext);
  const settingsLayout = useMemo(
    () => getInitialLayout(settingsAdapter.getSettings().canvasLayoutDirection),
    [settingsAdapter],
  );
  const activeLayout =
    settingsLayout ?? localStorage.getItem(LocalStorageKeys.CanvasLayout) ?? CanvasDefaults.DEFAULT_LAYOUT;

  const controller = useVisualizationController();
  const [initialized, setInitialized] = useState(
    () => controller.hasGraph() && controller.getGraph().getLayout() !== undefined,
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  /** The same selection, readable by the draw effect, which must not re-run whenever it changes */
  const selectedIdsRef = useRef(selectedIds);
  const applySelectedIds = useCallback((ids: string[]) => {
    selectedIdsRef.current = ids;
    setSelectedIds(ids);
  }, []);
  const [sidebarWidth, setSidebarWidth] = useLocalStorage(
    LocalStorageKeys.CanvasSidebarWidth,
    CanvasDefaults.DEFAULT_SIDEBAR_WIDTH,
  );

  /** Context to interact with the Canvas catalog */
  const catalogModalContext = useContext(CatalogModalContext);

  const isGraphEmpty = nodes.length === 0 && edges.length === 0;
  const wasGraphEmpty = controller.getState<CanvasState>()[SETTLED_EMPTY_STATE];
  useEffect(() => {
    if (!isModelResolving) {
      controller.setState({ [SETTLED_EMPTY_STATE]: isGraphEmpty });
    }
  }, [controller, isGraphEmpty, isModelResolving]);

  /**
   * Topology id of the node that was last focused or selected. It is kept when the selection is cleared,
   * so focus can return to the same node on every Escape or background click.
   */
  const lastNodeIdRef = useRef<string | undefined>(undefined);

  const clearSelection = useCallback(() => {
    applySelectedIds([]);
    requestAnimationFrame(() => {
      const nodeId = lastNodeIdRef.current;
      const canvasNode = nodeId ? findCanvasNode(nodeId) : null;
      canvasNode?.focus({ preventScroll: true });
      // No node was focused yet, or it was removed, collapsed away or cannot take focus
      if (!canvasNode || document.activeElement !== canvasNode) {
        lastNodeIdRef.current = undefined;
        document.getElementById(CanvasDefaults.CANVAS_MAIN_ID)?.focus({ preventScroll: true });
      }
    });
  }, [applySelectedIds]);

  const handleFocus = useCallback((event: React.FocusEvent) => {
    const target = event.target;
    if (target instanceof SVGElement && target.matches(CANVAS_NODE_SELECTOR)) {
      lastNodeIdRef.current = target.closest<SVGElement>('[data-id]')?.dataset.id;
    }
  }, []);

  const selectedVizNode = useSelectedVizNode(selectedIds);
  // While a model resolves, the canvas still shows the previous one, where the selected step's path may name another step
  useDeleteHotkey(isModelResolving || blocked || hotkeysDisabled ? undefined : selectedVizNode, clearSelection);

  const handleSelection = useCallback<SelectionEventListener>(
    (ids) => {
      applySelectedIds(ids);
      if (ids.length === 1) {
        lastNodeIdRef.current = ids[0];
      }
      setInitialized(controller.hasGraph() && controller.getGraph().getLayout() !== undefined);
    },
    [applySelectedIds, controller],
  );
  useEventListener<SelectionEventListener>(SELECTION_EVENT, handleSelection);

  /**
   * Of the nodes selected now, those the model about to be drawn still holds. A redraw must not take the selection
   * away from a node that is still there: the model is rebuilt on its own after returning to the canvas, and dropping
   * the selection then closes the side bar of a step the user has just opened.
   */
  const getSelectedIdsKeptByModel = useCallback((modelNodes: CanvasNode[]): string[] => {
    const selection = selectedIdsRef.current;
    if (selection.length === 0) return selection;

    const modelNodeIds = new Set(modelNodes.map((modelNode) => modelNode.id));
    /*
     * A new array even when it holds the same ids: the side bar resolves its node from the graph whenever this
     * identity changes, and the redraw has just replaced the node the ids stand for.
     */
    return selection.filter((id) => modelNodeIds.has(id));
  }, []);

  /** Draw graph */
  useEffect(() => {
    if (isModelResolving) {
      return;
    }

    const selectionToDraw = consumeNodeSelection(controller, nodes) ?? getSelectedIdsKeptByModel(nodes);

    const model: Model = {
      nodes,
      edges,
      graph: {
        id: 'g1',
        type: 'graph',
        layout: activeLayout,
      },
    };

    if (!initialized || wasGraphEmpty) {
      controller.fromModel(model, false);
      controller.fireEvent(SELECTION_EVENT, selectionToDraw);

      requestAnimationFrame(() => {
        controller.getGraph().fit(CanvasDefaults.CANVAS_FIT_PADDING);
      });
      return;
    }

    controller.fromModel(model, true);
    if (applyCollapseOnUpdate) {
      applyCollapseState(controller);
    }
    controller.getGraph().layout();
    controller.fireEvent(SELECTION_EVENT, selectionToDraw);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, nodes, edges, isModelResolving, applyCollapseOnUpdate]);

  useSelectedNodePanIntoView(selectedIds);
  useKeepCenterOnResize(selectedIds, getCanvasMainSize);

  const controlButtons = useMemo(() => {
    const customButtons: TopologyControlButton[] = [];

    // Only show layout toggle buttons in 'user' mode
    const settings = settingsAdapter.getSettings();
    if (settings.canvasLayoutDirection === CanvasLayoutDirection.SelectInCanvas) {
      customButtons.push(
        {
          id: 'topology-control-bar-h_layout-button',
          icon: <NetworkIcon />,
          tooltip: 'Layout nodes horizontally',
          callback: action(() => {
            localStorage.setItem(LocalStorageKeys.CanvasLayout, LayoutType.DagreHorizontal);
            controller.getGraph().setLayout(LayoutType.DagreHorizontal);
            controller.getGraph().layout();
          }),
        },
        {
          id: 'topology-control-bar-v_layout-button',
          icon: <NetworkIcon className="canvas-layout-icon-vertical" />,
          tooltip: 'Layout nodes vertically',
          callback: action(() => {
            localStorage.setItem(LocalStorageKeys.CanvasLayout, LayoutType.DagreVertical);
            controller.getGraph().setLayout(LayoutType.DagreVertical);
            controller.getGraph().layout();
          }),
        },
      );
    }

    if (catalogModalContext) {
      customButtons.push({
        id: 'topology-control-bar-catalog-button',
        icon: <Catalog />,
        tooltip: 'Open Catalog',
        callback: action(async () => {
          await catalogModalContext.getNewComponent();
        }),
      });
    }

    return createTopologyControlButtons({
      ...defaultControlButtonsOptions,
      fitToScreen: false,
      zoomInIcon: <ZoomIn />,
      zoomInCallback: action(() => {
        controller.getGraph().scaleBy(4 / 3);
      }),
      zoomOutIcon: <ZoomOut />,
      zoomOutCallback: action(() => {
        controller.getGraph().scaleBy(3 / 4);
      }),
      resetViewIcon: <FitToScreen />,
      resetViewCallback: action(() => {
        controller.getGraph().reset();
        controller.getGraph().layout();
        controller.getGraph().fit(CanvasDefaults.CANVAS_FIT_PADDING);
      }),
      legend: false,
      customButtons,
    });
  }, [catalogModalContext, controller, settingsAdapter]);

  const handleCanvasClick = useCallback(
    (event: React.MouseEvent) => {
      // Only the graph's own background rectangle counts, not rects inside nodes, groups or toolbars
      const target = event.target;
      if (target instanceof SVGElement && target.matches('[data-kind="graph"] > rect')) {
        clearSelection();
      }
    },
    [clearSelection],
  );

  useArrowKeyNavigation(nodes);

  /** Holds the children, like the empty state, which are laid over the graph */
  const overlayRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      const target = event.target as Node;
      // Escape inside the overlay or outside the canvas DOM tree (e.g. portaled dropdowns/modals) belongs to its own controls
      if (event.key === 'Escape' && event.currentTarget.contains(target) && !overlayRef.current?.contains(target)) {
        clearSelection();
      }
    },
    [clearSelection],
  );

  const isSidebarOpen = useMemo(() => selectedIds.length > 0, [selectedIds.length]);

  /** Tells the graph of this surface that it is the one of `#canvas-main`, and whether that canvas is blocked */
  const mainCanvasContext = useMemo(() => ({ blocked }), [blocked]);

  /** Whether the search bar of the open side bar already took the focus, so a redraw does not take it again */
  const isSidebarSearchFocusedRef = useRef(false);

  /**
   * Move focus to the search bar when the sidebar opens for a step. A redraw resolves the selected node again but
   * keeps it selected, so it must not take the focus back from wherever the user is, like the source editor next to
   * the canvas in VS Code.
   */
  useEffect(
    function focusSidebarSearchWhenSidebarOpens() {
      if (!selectedVizNode) {
        isSidebarSearchFocusedRef.current = false;
        return;
      }
      if (isSidebarSearchFocusedRef.current) return;

      isSidebarSearchFocusedRef.current = true;
      requestAnimationFrame(() => {
        const searchInput = document.querySelector<HTMLElement>('[data-testid="filter-fields"]');
        // preventScroll: the drawer panel is still sliding in from off-screen at this point, so a plain
        // focus() would scroll the drawer's overflow container and make the canvas jump sideways
        searchInput?.focus({ preventScroll: true });
      });
    },
    [selectedVizNode],
  );

  return (
    <TopologyView
      id={CanvasDefaults.CANVAS_MAIN_ID}
      className={clsx({ hidden: !initialized })}
      defaultSideBarSize={sidebarWidth + 'px'}
      minSideBarSize="210px"
      onSideBarResize={setSidebarWidth}
      sideBarResizable
      sideBarOpen={isSidebarOpen}
      sideBar={
        isSidebarOpen ? (
          <div className="canvas-blockable" inert={blocked || undefined}>
            <CanvasSideBar vizNode={selectedVizNode} onClose={clearSelection} />
          </div>
        ) : null
      }
      contextToolbar={contextToolbar}
      controlBar={
        <div className="canvas-blockable" inert={blocked || undefined}>
          <TopologyControlBar controlButtons={controlButtons} />
        </div>
      }
      onFocus={handleFocus}
      onClick={handleCanvasClick}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      aria-label="Route canvas"
    >
      <CanvasOverlayContext.Provider
        value={overlaySource?.model.nodes === nodes && overlaySource.model.edges === edges ? overlaySource : undefined}
      >
        <MainCanvasContext.Provider value={mainCanvasContext}>
          <div className="canvas-blockable" inert={blocked || undefined}>
            <VisualizationSurface state={{ selectedIds }} />
          </div>
        </MainCanvasContext.Provider>
      </CanvasOverlayContext.Provider>
      {children && (
        <div ref={overlayRef} className={clsx('canvas-overlay', { 'canvas-overlay-blocking': blocked })}>
          {children}
        </div>
      )}
    </TopologyView>
  );
};
