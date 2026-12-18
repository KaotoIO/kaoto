import { CatalogLibrary } from '@kaoto/camel-catalog/types';
import { vi } from 'vitest';

/**
 * A catalog library like the real `index.json`. Without a saved choice, the integration default is
 * `Camel Main 4.20.0.redhat-00010` (the highest redhat Main, although `Camel Main 4.23.0` is higher), and the test
 * file default is `Citrus 4.9.0`.
 */
export const CATALOG_LIBRARY: CatalogLibrary = {
  version: 1,
  name: 'Test catalog library',
  starterTemplates: 'starter-templates.json',
  xsltCatalogs: 'xslt-catalogs.json',
  definitions: [
    {
      name: 'Camel Main 4.18.3.redhat-00005',
      version: '4.18.3.redhat-00005',
      runtime: 'Main',
      fileName: 'main-4.18.3.json',
    },
    {
      name: 'Camel Main 4.20.0.redhat-00010',
      version: '4.20.0.redhat-00010',
      runtime: 'Main',
      fileName: 'main-4.20.0.json',
    },
    { name: 'Camel Main 4.23.0', version: '4.23.0', runtime: 'Main', fileName: 'main-4.23.0.json' },
    { name: 'Camel Quarkus 3.20.0', version: '3.20.0', runtime: 'Quarkus', fileName: 'quarkus-3.20.0.json' },
    { name: 'Citrus 4.8.0', version: '4.8.0', runtime: 'Citrus', fileName: 'citrus-4.8.0.json' },
    { name: 'Citrus 4.9.0', version: '4.9.0', runtime: 'Citrus', fileName: 'citrus-4.9.0.json' },
  ],
};

/**
 * Replaces `fetch` with a stub that answers every request with the library, or with what `respond` returns.
 * Undo it with `vi.unstubAllGlobals()`.
 */
export const stubCatalogFetch = (
  respond: () => Promise<Response> = () => Promise.resolve(new Response(JSON.stringify(CATALOG_LIBRARY))),
) => {
  const fetchStub = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => respond());
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
};
