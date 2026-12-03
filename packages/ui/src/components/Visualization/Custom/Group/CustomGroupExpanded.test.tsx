import {
  action,
  BaseEdge,
  DndManager,
  DndManagerImpl,
  DndStore,
  NodeModel,
  Rect,
  Visualization,
} from '@patternfly/react-topology';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { CatalogModalContext, CatalogModalContextValue } from '../../../../dynamic-catalog/catalog-modal.provider';
import { createVisualizationNode, IVisualizationNode } from '../../../../models';
import { TestProvidersWrapper } from '../../../../stubs';
import { TopologyElementWrapper } from '../../../../stubs/topology-element-wrapper';
import { ControllerService } from '../../Canvas/controller.service';
import { GROUP_DRAG_TYPE, NODE_DRAG_TYPE } from '../customComponentUtils';
import { CustomGroupExpanded } from './CustomGroupExpanded';

const GROUP_ID = 'node-choice-1';

describe('CustomGroupExpanded', () => {
  let controller: Visualization;

  /** Builds a real controller holding the expanded group (and any extra node) */
  const createController = (groupData?: NodeModel['data'], extraNodes: NodeModel[] = []) => {
    controller = ControllerService.createController();
    controller.fromModel(
      {
        graph: { id: 'g1', type: 'graph' },
        nodes: [
          { id: GROUP_ID, type: 'group', group: true, x: 0, y: 0, width: 100, height: 50, data: groupData },
          ...extraNodes,
        ],
      },
      false,
    );
  };

  beforeEach(() => {
    createController();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function renderInContext(children: React.ReactNode) {
    const { Provider } = await TestProvidersWrapper();
    const element = controller.getNodeById(GROUP_ID)!;
    const result = render(
      <Provider>
        <TopologyElementWrapper controller={controller} element={element}>
          {children}
        </TopologyElementWrapper>
      </Provider>,
    );
    // Wait for async icon loading to complete
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return result;
  }

  const createChoiceVizNode = (overrides: Partial<IVisualizationNode['data']> = {}) => {
    const vizNode = createVisualizationNode('choice-1', {
      name: 'choice',
      path: 'route.from.steps.0.choice',
      isPlaceholder: false,
      isGroup: false,
      iconUrl: '',
      title: '',
      description: '',
      ...overrides,
    }) as IVisualizationNode;
    vi.spyOn(vizNode, 'getNodeLabel').mockReturnValue('Choice');
    vi.spyOn(vizNode, 'getNodeValidationText').mockResolvedValue(undefined);

    return vizNode;
  };

  it.each(['self', 'ancestor'] as const)(
    'dims the SVG wrapper during %s drag without applying opacity to foreignObject and restores it after cancellation',
    async (dragTarget) => {
      const vizNode = createChoiceVizNode();
      const ancestor = createChoiceVizNode({ path: 'route.from.steps.0' });
      vi.spyOn(vizNode, 'getId').mockReturnValue('route');
      vi.spyOn(ancestor, 'getId').mockReturnValue('route');
      createController({ vizNode }, [
        {
          id: 'ancestor',
          type: 'group',
          group: true,
          x: 0,
          y: 0,
          width: 500,
          height: 400,
          data: { vizNode: ancestor },
        },
      ]);
      const element = controller.getNodeById(GROUP_ID)!;
      const { container } = await renderInContext(
        <CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />,
      );
      const body = container.querySelector('.custom-group__body');
      const bodyWrapper = body?.parentElement;
      const dropArea = container.querySelector('.custom-group__drop-area');
      expect(body).not.toHaveAttribute('opacity');
      const manager: DndManager = controller.getStore<DndStore>().dndManager;
      const [source] = manager.registerSource({
        type: GROUP_DRAG_TYPE,
        canDrag: () => true,
        beginDrag: () => (dragTarget === 'self' ? element : controller.getNodeById('ancestor')!),
        drag: () => {},
        endDrag: () => {},
        canCancel: () => true,
      });
      act(() => {
        manager.beginDrag(source, undefined, 10, 10, 10, 10);
      });
      expect(bodyWrapper).toHaveAttribute('opacity', '0.5');
      expect(body).not.toHaveAttribute('opacity');
      expect(dropArea).not.toHaveAttribute('opacity');
      await act(async () => {
        manager.cancel();
        await manager.endDrag();
      });
      expect(body).not.toHaveAttribute('opacity');
      expect(bodyWrapper).not.toHaveAttribute('opacity');
    },
  );

  it('leaves the warning badge out of the interaction indicator while the group is dragged', async () => {
    const vizNode = createChoiceVizNode();
    vi.spyOn(vizNode, 'getNodeValidationText').mockResolvedValue('Some validation warning');
    createController({ vizNode });
    const element = controller.getNodeById(GROUP_ID)!;
    const { container } = await renderInContext(<CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />);
    const indicator = container.querySelector('.custom-group__indicator');
    expect(indicator).not.toHaveAttribute('mask');

    const manager: DndManager = controller.getStore<DndStore>().dndManager;
    const [source] = manager.registerSource({
      type: GROUP_DRAG_TYPE,
      canDrag: () => true,
      beginDrag: () => element,
      drag: () => {},
      endDrag: () => {},
      canCancel: () => true,
    });
    act(() => {
      manager.beginDrag(source, undefined, 10, 10, 10, 10);
    });

    const mask = container.querySelector('mask');
    expect(mask).toBeInTheDocument();
    expect(indicator).toHaveAttribute('mask', `url(#${mask!.id})`);

    await act(async () => {
      manager.cancel();
      await manager.endDrag();
    });
    expect(indicator).not.toHaveAttribute('mask');
    expect(container.querySelector('mask')).not.toBeInTheDocument();
  });

  it('should throw when element is not a Node', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const edgeElement = new BaseEdge();

    expect(() => {
      render(<CustomGroupExpanded element={edgeElement} openContextMenuAt={vi.fn()} />);
    }).toThrow('CustomGroupExpanded must be used only on Node elements');
  });

  it('should return null when element has no vizNode in data', async () => {
    createController({});
    const element = controller.getNodeById(GROUP_ID)!;

    const { container } = await renderInContext(<CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />);

    expect(container).toMatchSnapshot();
  });

  it('updates the group when visualization data disappears and returns', async () => {
    const vizNode = createChoiceVizNode();
    createController({ vizNode });
    const element = controller.getNodeById(GROUP_ID)!;
    await renderInContext(<CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />);

    act(
      action(() => {
        element.setData({});
      }),
    );
    expect(screen.queryByTestId('custom-group__choice-1')).not.toBeInTheDocument();
    act(
      action(() => {
        element.setData({ vizNode });
      }),
    );
    expect(screen.getByTestId('custom-group__choice-1')).toBeInTheDocument();
  });

  it('should render group container with data-testid when vizNode is provided', async () => {
    const vizNode = createChoiceVizNode();
    createController({ vizNode });
    const element = controller.getNodeById(GROUP_ID)!;

    await renderInContext(<CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />);

    const group = await screen.findByTestId('custom-group__choice-1');
    expect(group).toBeInTheDocument();
    expect(group).toHaveAttribute('data-grouplabel', 'Choice');
  });

  it('includes room for the group shadow inside the foreignObject paint bounds', async () => {
    const vizNode = createChoiceVizNode();
    createController({ vizNode });
    const element = controller.getNodeById(GROUP_ID)!;
    await renderInContext(<CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />);

    const group = await screen.findByTestId('custom-group__choice-1');
    const body = group.querySelector('foreignObject.custom-group__body');
    expect(body).toHaveAttribute('x', '-24');
    expect(body).toHaveAttribute('y', '-24');
    expect(body).toHaveAttribute('width', '148');
    expect(body).toHaveAttribute('height', '98');
    const dropArea = group.querySelector('rect.custom-group__drop-area');
    expect(dropArea).toHaveAttribute('x', '0');
    expect(dropArea).toHaveAttribute('y', '0');
    expect(dropArea).toHaveAttribute('width', '100');
    expect(dropArea).toHaveAttribute('height', '50');

    act(() => {
      element.setBounds(new Rect(40, 60, 200, 100));
    });

    expect(body).toHaveAttribute('x', '16');
    expect(body).toHaveAttribute('y', '36');
    expect(body).toHaveAttribute('width', '248');
    expect(body).toHaveAttribute('height', '148');
    expect(dropArea).toHaveAttribute('x', '40');
    expect(dropArea).toHaveAttribute('y', '60');
    expect(dropArea).toHaveAttribute('width', '200');
    expect(dropArea).toHaveAttribute('height', '100');
  });

  it('should fall back to iconAlt for the image alt text when description is empty', async () => {
    // The <img> only renders when iconUrl is truthy, and its `alt` uses
    // `description || iconAlt`. So to reach the iconAlt fallback (CustomGroupExpanded.tsx:236)
    // we need: iconUrl set, description empty, and iconAlt as a string.
    const vizNode = createChoiceVizNode({ iconUrl: 'data:image/svg+xml;base64,icon', iconAlt: 'Choice icon' });
    createController({ vizNode });
    const element = controller.getNodeById(GROUP_ID)!;

    await renderInContext(<CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />);

    expect(await screen.findByRole('img')).toHaveAttribute('alt', 'Choice icon');
  });

  it('should render icon placeholder when group has validation warnings', async () => {
    const vizNode = createChoiceVizNode();
    vi.spyOn(vizNode, 'getNodeValidationText').mockResolvedValue('Some validation warning');
    createController({ vizNode });
    const element = controller.getNodeById(GROUP_ID)!;

    await renderInContext(<CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />);

    expect(document.querySelector('.custom-group__container__icon-placeholder')).toBeInTheDocument();
  });

  it('calls getNodeDragAndDropDirection when droppable, canDrop and hover are true (line 162)', async () => {
    /** The group parent accepts special children, so the dragged `when` can be dropped into the `choice` group */
    const parentVizNode = createVisualizationNode('route', {
      name: 'route',
      path: 'route',
      isPlaceholder: false,
      isGroup: true,
      iconUrl: '',
      title: '',
      description: '',
    }) as IVisualizationNode;
    vi.spyOn(parentVizNode, 'getNodeInteraction').mockReturnValue({
      canHavePreviousStep: false,
      canHaveNextStep: false,
      canHaveChildren: true,
      canHaveSpecialChildren: true,
      canReplaceStep: false,
      canRemoveStep: false,
      canRemoveFlow: false,
      canBeDisabled: false,
    });

    const groupVizNode = createChoiceVizNode();
    parentVizNode.addChild(groupVizNode);
    vi.spyOn(groupVizNode, 'getCopiedContent').mockReturnValue({
      name: 'choice',
      definition: {},
    });

    const draggedVizNode = createVisualizationNode('when-0', {
      name: 'when',
      path: 'route.from.steps.0.choice.when.0',
      isPlaceholder: false,
      isGroup: false,
      iconUrl: '',
      title: '',
      description: '',
    }) as IVisualizationNode;
    vi.spyOn(draggedVizNode, 'getCopiedContent').mockReturnValue({
      name: 'choice',
      definition: {},
    });

    createController({ vizNode: groupVizNode }, [
      { id: 'node-when-0', type: 'node', x: 200, y: 0, width: 50, height: 50, data: { vizNode: draggedVizNode } },
    ]);
    const element = controller.getNodeById(GROUP_ID)!;
    const draggedElement = controller.getNodeById('node-when-0')!;

    /* Capture the id of the group drop target registered on the real drag and drop manager */
    const registerTargetSpy = vi.spyOn(DndManagerImpl.prototype, 'registerTarget');
    const catalogModalContext: CatalogModalContextValue = {
      getNewComponent: vi.fn(),
      checkCompatibility: vi.fn(() => true),
    };

    await renderInContext(
      <CatalogModalContext.Provider value={catalogModalContext}>
        <CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} />
      </CatalogModalContext.Provider>,
    );

    const dndManager: DndManager = controller.getStore<DndStore>().dndManager;
    const [groupTargetId] = registerTargetSpy.mock.results[0].value;
    const [draggedSourceId] = dndManager.registerSource({
      type: NODE_DRAG_TYPE,
      canDrag: () => true,
      beginDrag: () => draggedElement,
      drag: () => {},
      endDrag: () => {},
      canCancel: () => true,
    });

    /* Drag the `when` node over the group */
    act(() => {
      dndManager.beginDrag(draggedSourceId, undefined, 10, 10, 10, 10);
      dndManager.hover([groupTargetId]);
    });

    expect(catalogModalContext.checkCompatibility).toHaveBeenCalled();
    /* getNodeDragAndDropDirection resolves a forward drop, highlighted on the right while hovering */
    expect(screen.getByTestId(`${groupVizNode.getId()}|choice-1`)).toHaveClass(
      'custom-group__container__dropTarget-right',
    );
  });

  describe('keyboard', () => {
    const renderGroup = async (
      props: Partial<Pick<React.ComponentProps<typeof CustomGroupExpanded>, 'onSelect' | 'openContextMenuAt'>>,
    ) => {
      const vizNode = createChoiceVizNode({ path: 'route' });
      createController({ vizNode });
      const element = controller.getNodeById(GROUP_ID)!;
      await renderInContext(<CustomGroupExpanded element={element} openContextMenuAt={vi.fn()} {...props} />);
      return screen.getByTestId('custom-group__choice-1');
    };

    it('is focusable and exposes its role and label', async () => {
      const group = await renderGroup({});

      expect(group).toHaveAttribute('tabindex', '-1');
      expect(group).toHaveAttribute('role', 'button');
      expect(group).toHaveAttribute('aria-label', 'Choice');

      group.focus();
      expect(group).toHaveFocus();
    });

    it.each([
      { name: 'Enter', key: 'Enter' },
      { name: 'Space', key: ' ' },
    ])('calls onSelect when $name is pressed', async ({ key }) => {
      const onSelect = vi.fn();
      const group = await renderGroup({ onSelect });

      expect(fireEvent.keyDown(group, { key })).toBe(false);

      expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it.each([
      { name: 'Shift+F10', keyEvent: { key: 'F10', shiftKey: true } },
      { name: 'the ContextMenu key', keyEvent: { key: 'ContextMenu' } },
    ])('opens the context menu at the bottom-left of the group when $name is pressed', async ({ keyEvent }) => {
      const openContextMenuAt = vi.fn();
      const group = await renderGroup({ openContextMenuAt });
      vi.spyOn(group, 'getBoundingClientRect').mockReturnValue({ left: 12, bottom: 34 } as DOMRect);

      expect(fireEvent.keyDown(group, keyEvent)).toBe(false);

      expect(openContextMenuAt).toHaveBeenCalledTimes(1);
      expect(openContextMenuAt).toHaveBeenCalledWith(12, 34);
    });

    it('does not open the context menu for F10 without Shift', async () => {
      const openContextMenuAt = vi.fn();
      const group = await renderGroup({ openContextMenuAt });

      expect(fireEvent.keyDown(group, { key: 'F10' })).toBe(true);

      expect(openContextMenuAt).not.toHaveBeenCalled();
    });
  });
});
