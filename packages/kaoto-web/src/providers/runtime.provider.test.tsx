import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { PropsWithChildren } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useRuntimeContext } from '../hooks/useRuntimeContext';
import { fileUrl } from '../routes/file-url';
import { CATALOG_URL } from '../services/catalog/catalog-url';
import { InMemorySettingsAdapter } from '../stubs/in-memory-settings-adapter';
import { CATALOG_LIBRARY, stubCatalogFetch } from '../test/catalog-library';
import { RuntimeProvider } from './runtime.provider';
import { SettingsProvider } from './settings.provider';

/** The tree of the app: the settings, then the runtime above the nested file route, which holds the open file */
const createWrapper =
  (adapter: InMemorySettingsAdapter, path = '/workspace') =>
  ({ children }: PropsWithChildren) => (
    <MemoryRouter initialEntries={[path]}>
      <SettingsProvider adapter={adapter}>
        <Routes>
          <Route
            path="workspace"
            element={
              <RuntimeProvider>
                <div data-testid="child">{children}</div>
              </RuntimeProvider>
            }
          >
            <Route path="file/*" element={null} />
          </Route>
        </Routes>
      </SettingsProvider>
    </MemoryRouter>
  );

const renderRuntime = (adapter = new InMemorySettingsAdapter(), path?: string) =>
  renderHook(() => useRuntimeContext(), { wrapper: createWrapper(adapter, path) });

describe('RuntimeProvider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('the settings gate', () => {
    it('shows a loading state, not its children, while the settings load', async () => {
      stubCatalogFetch();
      const adapter = new InMemorySettingsAdapter();
      const { release } = adapter.delayReads();
      const Wrapper = createWrapper(adapter);

      render(
        <Wrapper>
          <p>content</p>
        </Wrapper>,
      );

      expect(screen.getByTestId('settings-loading')).toBeInTheDocument();
      expect(screen.queryByText('content')).not.toBeInTheDocument();

      release();
      expect(await screen.findByText('content')).toBeInTheDocument();
    });

    it('shows the error with a retry when the settings cannot be loaded', async () => {
      stubCatalogFetch();
      const adapter = new InMemorySettingsAdapter();
      adapter.readError = new Error('cannot read the settings');
      const Wrapper = createWrapper(adapter);
      render(
        <Wrapper>
          <p>content</p>
        </Wrapper>,
      );
      expect(await screen.findByText('cannot read the settings')).toBeInTheDocument();
      expect(screen.queryByText('content')).not.toBeInTheDocument();

      adapter.readError = undefined;
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

      expect(await screen.findByText('content')).toBeInTheDocument();
    });

    it('shows an empty error message when the settings fail to load with an empty message', async () => {
      stubCatalogFetch();
      const adapter = new InMemorySettingsAdapter();
      adapter.readError = new Error('');
      const Wrapper = createWrapper(adapter);
      render(
        <Wrapper>
          <p>content</p>
        </Wrapper>,
      );
      expect(await screen.findByText('The settings could not be loaded')).toBeInTheDocument();
    });
  });

  describe('the catalogs', () => {
    it('fetches the catalogs of the catalogUrl setting and derives the basePath from it', async () => {
      const fetchStub = stubCatalogFetch();
      const adapter = new InMemorySettingsAdapter({ catalogUrl: 'https://host/catalog/index.json' });

      const { result } = renderRuntime(adapter);

      await waitFor(() => {
        expect(result.current?.catalogStatus).toBe('ready');
      });
      expect(fetchStub).toHaveBeenCalledWith('https://host/catalog/index.json', {
        signal: expect.any(AbortSignal),
      });
      expect(result.current.catalogLibrary).toEqual(CATALOG_LIBRARY);
      expect(result.current.basePath).toBe('https://host/catalog');
    });

    /* An empty setting means the bundled catalog, which the editor also has to resolve its files against */
    it('falls back to the bundled catalog when no catalog URL is saved', async () => {
      const fetchStub = stubCatalogFetch();

      const { result } = renderRuntime(new InMemorySettingsAdapter({ catalogUrl: '' }));

      await waitFor(() => {
        expect(result.current?.catalogStatus).toBe('ready');
      });
      expect(fetchStub).toHaveBeenCalledWith(CATALOG_URL, { signal: expect.any(AbortSignal) });
      expect(result.current.basePath).toBe(CATALOG_URL.slice(0, CATALOG_URL.lastIndexOf('/')));
    });

    it('does not hold its children back while the catalogs load', async () => {
      stubCatalogFetch(() => new Promise(() => undefined));

      const { result } = renderRuntime();

      await waitFor(() => {
        expect(result.current).toBeTruthy();
      });
      expect(result.current.catalogStatus).toBe('loading');
      expect(result.current.catalogLibrary).toBeUndefined();
      expect(result.current.selectedCatalog).toBeUndefined();
    });

    it('reports an error status when the catalogs cannot be fetched', async () => {
      stubCatalogFetch(() => Promise.reject(new Error('offline')));

      const { result } = renderRuntime();

      await waitFor(() => {
        expect(result.current?.catalogStatus).toBe('error');
      });
      expect(result.current.selectedCatalog).toBeUndefined();
    });

    it('aborts the fetch when it unmounts', async () => {
      const fetchStub = stubCatalogFetch(() => new Promise(() => undefined));
      const { result, unmount } = renderRuntime();
      await waitFor(() => {
        expect(result.current).toBeTruthy();
      });
      await waitFor(() => {
        expect(fetchStub).toHaveBeenCalled();
      });
      const signal = fetchStub.mock.calls[0][1]?.signal;
      expect(signal?.aborted).toBe(false);

      unmount();

      expect(signal?.aborted).toBe(true);
    });

    it('does not set state if the fetch resolves or rejects after being aborted', async () => {
      let resolveFetch!: (value: Response) => void;
      let rejectFetch!: (reason: Error) => void;
      const fetchPromise = new Promise<Response>((resolve, reject) => {
        resolveFetch = resolve;
        rejectFetch = reject;
      });
      const fetchStub = stubCatalogFetch(() => fetchPromise);
      const { unmount } = renderRuntime();

      await waitFor(() => {
        expect(fetchStub).toHaveBeenCalled();
      });
      const signal = fetchStub.mock.calls[0][1]?.signal;

      unmount();
      expect(signal?.aborted).toBe(true);

      resolveFetch(new Response(JSON.stringify(CATALOG_LIBRARY)));
      rejectFetch(new Error('AbortError'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    it('does not set state if the fetch is rejected after being aborted', async () => {
      let rejectFetch!: (reason: Error) => void;
      const fetchPromise = new Promise<Response>((_resolve, reject) => {
        rejectFetch = reject;
      });
      const fetchStub = stubCatalogFetch(() => fetchPromise);
      const { unmount } = renderRuntime();

      await waitFor(() => {
        expect(fetchStub).toHaveBeenCalled();
      });
      const signal = fetchStub.mock.calls[0][1]?.signal;

      unmount();
      expect(signal?.aborted).toBe(true);

      rejectFetch(new Error('AbortError'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  describe('the selected catalog of an integration', () => {
    it('is the catalog with the saved runtime name', async () => {
      stubCatalogFetch();
      const adapter = new InMemorySettingsAdapter({ runtimeCatalogName: 'Camel Main 4.23.0' });

      const { result } = renderRuntime(adapter, fileUrl('flow.camel.yaml'));

      await waitFor(() => {
        expect(result.current?.selectedCatalog?.name).toBe('Camel Main 4.23.0');
      });
    });

    it.each([
      ['empty', ''],
      ['unknown', 'Camel Main 1.0.0'],
    ])('is the default catalog when the saved name is %s', async (_label, runtimeCatalogName) => {
      stubCatalogFetch();

      const { result } = renderRuntime(new InMemorySettingsAdapter({ runtimeCatalogName }), fileUrl('flow.camel.yaml'));

      await waitFor(() => {
        expect(result.current?.selectedCatalog?.name).toBe('Camel Main 4.20.0.redhat-00010');
      });
    });
  });

  describe('the selected catalog of a test file', () => {
    const testFileUrl = fileUrl('orders/order.citrus.yaml');

    it('is the catalog with the saved testing name', async () => {
      stubCatalogFetch();
      const adapter = new InMemorySettingsAdapter({ testingCatalogName: 'Citrus 4.8.0' });

      const { result } = renderRuntime(adapter, testFileUrl);

      await waitFor(() => {
        expect(result.current?.selectedCatalog?.name).toBe('Citrus 4.8.0');
      });
    });

    it('is the highest Citrus catalog when no testing name was saved', async () => {
      stubCatalogFetch();

      const { result } = renderRuntime(new InMemorySettingsAdapter(), testFileUrl);

      await waitFor(() => {
        expect(result.current?.selectedCatalog?.name).toBe('Citrus 4.9.0');
      });
    });

    it('is the default Citrus catalog when the saved testing name is unknown', async () => {
      stubCatalogFetch();

      const { result } = renderRuntime(
        new InMemorySettingsAdapter({ testingCatalogName: 'Citrus 1.0.0' }),
        testFileUrl,
      );

      await waitFor(() => {
        expect(result.current?.selectedCatalog?.name).toBe('Citrus 4.9.0');
      });
    });
  });
});
