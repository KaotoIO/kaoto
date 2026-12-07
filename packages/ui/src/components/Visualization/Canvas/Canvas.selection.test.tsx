import catalogLibrary from '@kaoto/camel-catalog/index.json';
import { CatalogLibrary } from '@kaoto/camel-catalog/types';
import { VisualizationProvider } from '@patternfly/react-topology';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import { DynamicCatalogRegistry } from '../../../dynamic-catalog/dynamic-catalog-registry';
import { CamelRouteVisualEntity } from '../../../models/visualization/flows';
import { TestProvidersWrapper } from '../../../stubs';
import { camelRouteJson } from '../../../stubs/camel-route';
import { getFirstCatalogMap, setupDynamicCatalogRegistry } from '../../../stubs/test-load-catalog';
import { buildDesignerCanvasModel } from '../designer-canvas-model';
import { Canvas } from './Canvas';
import { CanvasNodesAndEdges } from './canvas.models';
import { ControllerService } from './controller.service';

/**
 * Renders a canvas whose model can be replaced, as an edit to the source or a remount of the designer does.
 * Returns the step under test and a way to draw another model.
 */
const renderCanvasForEntity = async (entity: CamelRouteVisualEntity) => {
  const { Provider } = await TestProvidersWrapper();
  const model = buildDesignerCanvasModel([await entity.toVizNode()]);
  const step = model.nodes.find((node) => node.data?.vizNode?.data.path === 'route.from')!;

  const controller = ControllerService.createController();
  // jsdom has no viewport dimensions; keep real node renderers mounted.
  controller.setRenderConstraint(false);

  let drawModel: (model: CanvasNodesAndEdges) => void = () => {};
  const Content = () => {
    const [current, setCurrent] = useState(model);
    drawModel = setCurrent;
    return (
      <VisualizationProvider controller={controller}>
        {/* Stands for whatever else holds the focus, like the source editor beside the canvas in VS Code */}
        <input aria-label="Outside the canvas" />
        <Canvas {...current} />
      </VisualizationProvider>
    );
  };

  render(
    <Provider>
      <Content />
    </Provider>,
  );

  const stepElement = await screen.findByTestId(`custom-node__${step.data!.vizNode!.id}`);
  fireEvent.click(stepElement);
  expect(stepElement).toHaveAttribute('data-selected', 'true');

  return {
    entity,
    drawModel: (next: CanvasNodesAndEdges) => {
      act(() => {
        drawModel(next);
      });
    },
  };
};

/** The model the entity resolves to now, with the nodes rebuilt from scratch as a redraw does */
const rebuildModel = async (entity: CamelRouteVisualEntity) => buildDesignerCanvasModel([await entity.toVizNode()]);

describe('Canvas selection across a redraw', () => {
  it('keeps the selected step when the rebuilt model still holds it', async () => {
    const entity = new CamelRouteVisualEntity(structuredClone(camelRouteJson));
    const { drawModel } = await renderCanvasForEntity(entity);

    const redrawn = await rebuildModel(entity);
    drawModel(redrawn);

    const step = redrawn.nodes.find((node) => node.data?.vizNode?.data.path === 'route.from')!;
    expect(await screen.findByTestId(`custom-node__${step.data!.vizNode!.id}`)).toHaveAttribute(
      'data-selected',
      'true',
    );
  });

  it('drops the selection when the rebuilt model no longer holds the selected step', async () => {
    const entity = new CamelRouteVisualEntity(structuredClone(camelRouteJson));
    const { drawModel } = await renderCanvasForEntity(entity);

    // Renaming the route re-scopes every node id, so the selected one is no longer part of the model
    entity.setId('renamed-route');
    const redrawn = await rebuildModel(entity);
    drawModel(redrawn);

    const step = redrawn.nodes.find((node) => node.data?.vizNode?.data.path === 'route.from')!;
    expect(await screen.findByTestId(`custom-node__${step.data!.vizNode!.id}`)).toHaveAttribute(
      'data-selected',
      'false',
    );
  });

  it('does not take the focus back to the side bar when the rebuilt model still holds the selected step', async () => {
    // Without a schema the side bar renders the node source instead of the form, and its search input
    setupDynamicCatalogRegistry(await getFirstCatalogMap(catalogLibrary as CatalogLibrary));
    onTestFinished(() => {
      DynamicCatalogRegistry.get().clearRegistry();
    });
    const entity = new CamelRouteVisualEntity(structuredClone(camelRouteJson));
    const { drawModel } = await renderCanvasForEntity(entity);

    const searchInput = await screen.findByTestId('filter-fields');
    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    /* The user goes on typing elsewhere while the canvas follows the edit */
    const outside = screen.getByLabelText('Outside the canvas');
    outside.focus();
    drawModel(await rebuildModel(entity));

    /* The side bar form is mounted again for the rebuilt node, and its search input would be focused on a frame */
    await screen.findByTestId('filter-fields');
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    expect(outside).toHaveFocus();
  });
});
