import { CamelYamlDsl } from '@kaoto/camel-catalog/types';
import { VisualizationProvider } from '@patternfly/react-topology';
import { fireEvent, render } from '@testing-library/react';
import { parse } from 'yaml';

import { CamelRouteResource } from '../../../../models/camel';
import { EntityType } from '../../../../models/entities';
import { KaotoResource } from '../../../../models/kaoto-resource';
import { TestProvidersWrapper } from '../../../../stubs';
import { ControllerService } from '../../Canvas/controller.service';
import { ExportDocument } from './ExportDocument';

describe('FlowExportDocument.tsx', () => {
  let camelResource: KaotoResource;

  // The preview loads on demand: load it up front, so that its first load doesn't count against the waits of the tests
  beforeAll(async () => {
    await import('./ExportDocumentPreviewModal');
  }, 30_000);

  beforeEach(async () => {
    camelResource = new CamelRouteResource();
    camelResource.addNewEntity(EntityType.Route);
    camelResource.addNewEntity(EntityType.RouteConfiguration);
    // Materialize the new entities into source so the wrapper's re-initialize()
    // (which rebuilds entities from source) preserves them — mirrors how runtime
    // recreates the resource from serialized code on `code:updated`.
    camelResource = new CamelRouteResource(parse(await camelResource.toSourceCode()) as CamelYamlDsl);
  });

  afterEach(() => vi.clearAllMocks());

  it('should be render', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { Provider } = await TestProvidersWrapper({ camelResource });
    const wrapper = render(
      <VisualizationProvider controller={ControllerService.createController()}>
        <Provider>
          <ExportDocument />
        </Provider>
      </VisualizationProvider>,
    );

    const exportButton = wrapper.getByTestId('documentationPreviewButton');
    expect(exportButton).toBeInTheDocument();
    fireEvent.click(exportButton);

    const previewModal = await wrapper.findByTestId('documentationPreviewModal');
    expect(previewModal).toBeInTheDocument();
    const dropdown = wrapper.getByTestId('entities-list-btn');
    fireEvent.click(dropdown);

    const showAllBtn = wrapper.getByTestId('toggle-btn-all-show');
    fireEvent.click(showAllBtn);

    const header = await wrapper.findByTestId('documentationPreviewModal');
    expect(header).toBeInTheDocument();

    const tables = await wrapper.findAllByTestId('export-document-preview-body');
    expect(tables).toHaveLength(1);
  });

  it('loads the preview once it is opened and shows a spinner meanwhile', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // The query makes Vite evaluate a fresh copy of the module, also when the worker loaded the preview before
    // @ts-expect-error -- TypeScript does not resolve a path with a query
    const fresh = (await import('./ExportDocument?on-demand')) as { ExportDocument: typeof ExportDocument };
    const { Provider } = await TestProvidersWrapper({ camelResource });
    const wrapper = render(
      <VisualizationProvider controller={ControllerService.createController()}>
        <Provider>
          <fresh.ExportDocument />
        </Provider>
      </VisualizationProvider>,
    );

    fireEvent.click(wrapper.getByTestId('documentationPreviewButton'));

    expect(wrapper.getByTestId('Loading markdown preview')).toBeInTheDocument();
    expect(wrapper.queryByTestId('documentationPreviewModal')).not.toBeInTheDocument();
    expect(await wrapper.findByTestId('documentationPreviewModal')).toBeInTheDocument();
  });

  it('removes the preview once it is closed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { Provider } = await TestProvidersWrapper({ camelResource });
    const wrapper = render(
      <VisualizationProvider controller={ControllerService.createController()}>
        <Provider>
          <ExportDocument />
        </Provider>
      </VisualizationProvider>,
    );
    fireEvent.click(wrapper.getByTestId('documentationPreviewButton'));
    await wrapper.findByTestId('documentationPreviewModal');

    fireEvent.click(wrapper.getByRole('button', { name: 'Close' }));

    expect(wrapper.queryByTestId('documentationPreviewModal')).not.toBeInTheDocument();
  });
});
