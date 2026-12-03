import { Visualization, VisualizationProvider } from '@patternfly/react-topology';
import { renderHook, waitFor } from '@testing-library/react';
import { FunctionComponent, PropsWithChildren } from 'react';

import { CatalogModalContext } from '../../../../dynamic-catalog/catalog-modal.provider';
import { CatalogKind } from '../../../../models';
import { CamelRouteResource } from '../../../../models/camel/camel-route-resource';
import { AddStepMode, IVisualizationNode } from '../../../../models/visualization/base-visual-entity';
import { IClipboardContent } from '../../../../models/visualization/clipboard';
import { ProcessorStepsService } from '../../../../models/visualization/flows/support/processor-steps.service';
import { createVisualizationNode } from '../../../../models/visualization/visualization-node';
import { ActionConfirmationModalContext } from '../../../../providers/action-confirmation-modal.provider';
import { EntitiesContext, EntitiesContextResult } from '../../../../providers/entities.provider';
import { ClipboardService } from '../../../../services/visualization/clipboard.service';
import { createMockEntitiesContext } from '../../../../stubs';
import { usePasteStep } from './paste-step.hook';

// Mock the permission API
Object.assign(navigator, {
  permissions: {
    query: vi.fn(),
  },
});

describe('usePasteStep', () => {
  const camelResource = new CamelRouteResource();
  let getCompatibleComponentsSpy: ReturnType<typeof vi.spyOn>;
  let mockEntitiesContext: EntitiesContextResult;

  beforeAll(async () => {
    mockEntitiesContext = await createMockEntitiesContext(camelResource);
    getCompatibleComponentsSpy = vi.spyOn(camelResource, 'getCompatibleComponents');
  });

  // Mock CatalogModalContext
  const mockCatalogModalContext = {
    setIsModalOpen: vi.fn(),
    getNewComponent: vi.fn(),
    checkCompatibility: vi.fn(),
  };

  const copiedContent = {
    name: 'log',
    definition: { id: 'test', message: 'hello' },
  };

  let controller: Visualization;

  beforeEach(() => {
    controller = new Visualization();
    controller.fromModel({ graph: { id: 'graph', type: 'graph' } });
    vi.spyOn(controller, 'fromModel');
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  /** A step node whose `pasteBaseEntityStep` is spied */
  const createStepNode = () => {
    const vizNode = createVisualizationNode('test', {
      name: 'test',
      isPlaceholder: false,
      isGroup: false,
      iconUrl: '',
      title: '',
      description: '',
    });
    vi.spyOn(vizNode, 'pasteBaseEntityStep').mockImplementation(() => {});

    return vizNode;
  };

  const mockPasteModalContext = {
    actionConfirmation: vi.fn(),
  };

  const wrapper: FunctionComponent<PropsWithChildren> = ({ children }) => (
    <VisualizationProvider controller={controller}>
      <EntitiesContext.Provider value={mockEntitiesContext}>
        <CatalogModalContext.Provider value={mockCatalogModalContext}>
          <ActionConfirmationModalContext.Provider value={mockPasteModalContext}>
            {children}
          </ActionConfirmationModalContext.Provider>
        </CatalogModalContext.Provider>
      </EntitiesContext.Provider>
    </VisualizationProvider>
  );

  it('should return the isCompatible false', async () => {
    const querySpy = vi
      .spyOn(navigator.permissions, 'query')
      .mockResolvedValueOnce({ state: 'granted' } as PermissionStatus);
    vi.spyOn(ClipboardService, 'paste').mockResolvedValueOnce(null);

    const vizNode = createVisualizationNode('test', {
      name: 'test',
      isPlaceholder: false,
      isGroup: false,
      iconUrl: '',
      title: '',
      description: '',
    });
    const { result } = renderHook(() => usePasteStep(vizNode, AddStepMode.InsertChildStep), { wrapper });

    await waitFor(() => {
      expect(result.current.isCompatible).toBe(false);
    });

    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it('should return the isCompatible true when clipboard-read permission returns rejected', async () => {
    const querySpy = vi.spyOn(navigator.permissions, 'query').mockRejectedValueOnce(new Error('Permission error'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const vizNode = createVisualizationNode('test', {
      name: 'test',
      isPlaceholder: false,
      isGroup: false,
      iconUrl: '',
      title: '',
      description: '',
    });
    const { result } = renderHook(() => usePasteStep(vizNode, AddStepMode.InsertChildStep), { wrapper });
    // Initially, isCompatible should be false
    expect(result.current.isCompatible).toBe(false);

    await waitFor(() => {
      expect(result.current.isCompatible).toBe(true);
    });

    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it('should call pasteBaseEntityStep() and updateEntitiesFromCamelResource()', async () => {
    vi.spyOn(navigator.permissions, 'query').mockResolvedValue({ state: 'granted' } as PermissionStatus);
    const mockVizNode = createStepNode();

    // Mock the ClipboardService.paste() to return a valid content
    const pasteSpy = vi
      .spyOn(ClipboardService, 'paste')
      .mockImplementation(async () => copiedContent as IClipboardContent);
    // Mock the compatibility check to return true
    vi.spyOn(mockCatalogModalContext, 'checkCompatibility').mockReturnValue(true);

    const { result } = renderHook(() => usePasteStep(mockVizNode, AddStepMode.AppendStep), { wrapper });
    await waitFor(() => {
      expect(result.current.isCompatible).toBe(true);
      // ClipboardService.paste() called once by the effect to check compatibility and populate the cache
      expect(pasteSpy).toHaveBeenCalledTimes(1);
      expect(getCompatibleComponentsSpy).toHaveBeenCalledTimes(1);
      expect(mockCatalogModalContext.checkCompatibility).toHaveBeenCalledTimes(1);
    });

    await result.current.onPasteStep();
    // onPasteStep reuses the cache — no additional paste() call
    expect(pasteSpy).toHaveBeenCalledTimes(1);
    expect(getCompatibleComponentsSpy).toHaveBeenCalledTimes(2);
    expect(mockCatalogModalContext.checkCompatibility).toHaveBeenCalledTimes(2);
    expect(mockVizNode.pasteBaseEntityStep).toHaveBeenCalledTimes(1);
    expect(mockEntitiesContext.updateEntitiesFromCamelResource).toHaveBeenCalledTimes(1);
  });

  it('should not call pasteBaseEntityStep() and updateEntitiesFromCamelResource()', async () => {
    vi.spyOn(navigator.permissions, 'query').mockRejectedValueOnce(new Error('Permission error'));
    const mockVizNode = createStepNode();

    // Mock the ClipboardService.paste() to return a content which isn't compatible
    const pasteSpy = vi.spyOn(ClipboardService, 'paste').mockImplementation(
      async () =>
        ({
          name: 'log',
          definition: { id: 'test', message: 'hello' },
        }) as IClipboardContent,
    );
    // checkCompatibility returns false → pasteBaseEntityStep should NOT be called
    vi.spyOn(mockCatalogModalContext, 'checkCompatibility').mockReturnValue(false);

    const { result } = renderHook(() => usePasteStep(mockVizNode, AddStepMode.AppendStep), { wrapper });
    await waitFor(() => {
      // The permission query failed, so the effect could not read the clipboard ahead of the click
      expect(pasteSpy).toHaveBeenCalledTimes(0);
      // Paste is offered anyway: whether the content fits is only knowable once it has been read
      expect(result.current.isCompatible).toBe(true);
    });

    await result.current.onPasteStep();
    // The read the effect could not do happens inside the click instead
    expect(pasteSpy).toHaveBeenCalledTimes(1);
    // ...and the content turns out not to fit here, so nothing is pasted
    expect(mockVizNode.pasteBaseEntityStep).toHaveBeenCalledTimes(0);
    expect(mockEntitiesContext.updateEntitiesFromCamelResource).toHaveBeenCalledTimes(0);
  });

  it('should paste on click when the clipboard could not be read ahead of it', async () => {
    // Firefox and Safari do not recognise the `clipboard-read` permission name, so the query
    // throws and the effect cannot prefetch. The paste must still work. Regression guard for
    // https://github.com/KaotoIO/kaoto/issues/5167
    vi.spyOn(navigator.permissions, 'query').mockRejectedValueOnce(new Error('Permission error'));
    const mockVizNode = createStepNode();

    const pasteSpy = vi
      .spyOn(ClipboardService, 'paste')
      .mockImplementation(async () => copiedContent as IClipboardContent);
    vi.spyOn(mockCatalogModalContext, 'checkCompatibility').mockReturnValue(true);

    const { result } = renderHook(() => usePasteStep(mockVizNode, AddStepMode.AppendStep), { wrapper });
    await waitFor(() => {
      expect(result.current.isCompatible).toBe(true);
    });
    expect(pasteSpy).toHaveBeenCalledTimes(0);

    await result.current.onPasteStep();

    expect(pasteSpy).toHaveBeenCalledTimes(1);
    expect(mockVizNode.pasteBaseEntityStep).toHaveBeenCalledTimes(1);
    expect(mockEntitiesContext.updateEntitiesFromCamelResource).toHaveBeenCalledTimes(1);
  });

  it('should tell the user when the clipboard holds nothing valid', async () => {
    vi.spyOn(navigator.permissions, 'query').mockRejectedValueOnce(new Error('Permission error'));
    const mockVizNode = createStepNode();

    // The click-time read finds nothing a step can be built from
    const pasteSpy = vi.spyOn(ClipboardService, 'paste').mockResolvedValue(null);

    const { result } = renderHook(() => usePasteStep(mockVizNode, AddStepMode.AppendStep), { wrapper });
    await waitFor(() => {
      expect(result.current.isCompatible).toBe(true);
    });

    await result.current.onPasteStep();

    expect(pasteSpy).toHaveBeenCalledTimes(1);
    expect(mockPasteModalContext.actionConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Invalid Paste Action', text: 'No valid content found in clipboard.' }),
    );
    expect(mockVizNode.pasteBaseEntityStep).toHaveBeenCalledTimes(0);
    expect(mockEntitiesContext.updateEntitiesFromCamelResource).toHaveBeenCalledTimes(0);
  });

  it('should not read the clipboard when there is no node to paste into', async () => {
    vi.spyOn(navigator.permissions, 'query').mockRejectedValueOnce(new Error('Permission error'));
    const pasteSpy = vi.spyOn(ClipboardService, 'paste');

    const { result } = renderHook(
      () => usePasteStep(undefined as unknown as IVisualizationNode, AddStepMode.AppendStep),
      { wrapper },
    );

    await result.current.onPasteStep();

    expect(pasteSpy).not.toHaveBeenCalled();
    expect(mockPasteModalContext.actionConfirmation).not.toHaveBeenCalled();
  });

  describe('onPasteStep', () => {
    const mockChoiceVizNode = createVisualizationNode('choice', {
      name: 'choice',
      primaryNodeId: { name: 'choice', catalogKind: CatalogKind.Pattern },
      isPlaceholder: false,
      isGroup: false,
      iconUrl: '',
      title: '',
      description: '',
    });
    mockChoiceVizNode.pasteBaseEntityStep = vi.fn();

    const getProcessorStepsPropertiesMock = vi.spyOn(ProcessorStepsService, 'getProcessorStepsProperties');

    const whenContent = {
      name: 'when',
      definition: {
        steps: [],
        simple: {
          expression: '${header.foo} == 1',
        },
      },
    } as IClipboardContent;

    beforeEach(() => {
      // Mock the ClipboardService.paste() to return a content which isn't compatible
      vi.spyOn(ClipboardService, 'paste').mockResolvedValue(whenContent);
      // Mock the compatibility check to return true
      vi.spyOn(mockCatalogModalContext, 'checkCompatibility').mockReturnValue(true);
    });

    it('should paste step with InsertSpecialChildStep mode', async () => {
      mockChoiceVizNode.getChildren = vi.fn().mockReturnValue(undefined);

      const { result } = renderHook(() => usePasteStep(mockChoiceVizNode, AddStepMode.InsertSpecialChildStep), {
        wrapper,
      });

      // Wait for the effect to populate the cache before calling onPasteStep
      await waitFor(() => {
        expect(result.current.isCompatible).toBe(true);
      });
      await result.current.onPasteStep();

      expect(mockChoiceVizNode.pasteBaseEntityStep).toHaveBeenCalledWith(
        whenContent,
        AddStepMode.InsertSpecialChildStep,
      );

      expect(getProcessorStepsPropertiesMock).toHaveBeenCalledWith(mockChoiceVizNode.data.primaryNodeId?.name);

      expect(mockEntitiesContext.updateEntitiesFromCamelResource).toHaveBeenCalled();
    });

    it('should call controller.fromModel() when mode is InsertSpecialChildStep and conditions are met', async () => {
      mockChoiceVizNode.getChildren = vi.fn().mockReturnValue([
        createVisualizationNode('test-when', {
          name: 'when',
          processorName: 'when',
          isPlaceholder: false,
          isGroup: false,
          iconUrl: '',
          title: '',
          description: '',
        }),
      ]);

      getProcessorStepsPropertiesMock.mockReturnValue([
        { name: 'when', type: 'array-clause' },
        { name: 'otherwise', type: 'array-clause' },
      ]);

      const { result } = renderHook(() => usePasteStep(mockChoiceVizNode, AddStepMode.InsertSpecialChildStep), {
        wrapper,
      });

      // Wait for the effect to populate the cache before calling onPasteStep
      await waitFor(() => {
        expect(result.current.isCompatible).toBe(true);
      });
      await result.current.onPasteStep();

      expect(controller.fromModel).toHaveBeenCalledWith({
        nodes: [],
        edges: [],
      });
    });
  });
});
