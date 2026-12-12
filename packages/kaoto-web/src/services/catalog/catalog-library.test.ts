import { afterEach, describe, expect, it, vi } from 'vitest';

import { CATALOG_LIBRARY, stubCatalogFetch } from '../../test/catalog-library';
import { fetchCatalogLibrary } from './catalog-library';

describe('fetchCatalogLibrary', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the library the url answers with, and passes the signal on', async () => {
    const fetchStub = stubCatalogFetch();
    const { signal } = new AbortController();

    const library = await fetchCatalogLibrary('/camel-catalog/index.json', signal);

    expect(library).toEqual(CATALOG_LIBRARY);
    expect(fetchStub).toHaveBeenCalledWith('/camel-catalog/index.json', { signal });
  });

  it('rejects with the status when the answer is not ok', async () => {
    stubCatalogFetch(() => Promise.resolve(new Response('', { status: 404 })));

    await expect(fetchCatalogLibrary('/camel-catalog/index.json')).rejects.toThrow('404');
  });

  it('rejects when the answer is not a catalog library', async () => {
    stubCatalogFetch(() => Promise.resolve(new Response(JSON.stringify({ name: 'not a library' }))));

    await expect(fetchCatalogLibrary('/camel-catalog/index.json')).rejects.toThrow('not a catalog library');
  });

  it.each([
    ['a null entry', [null]],
    ['an entry that is not an object', ['Camel Main 4.23.0']],
    ['an entry without a runtime', [{ name: 'Camel Main 4.23.0', version: '4.23.0' }]],
  ])('rejects when the definitions hold %s', async (_description, definitions) => {
    stubCatalogFetch(() => Promise.resolve(new Response(JSON.stringify({ definitions }))));

    await expect(fetchCatalogLibrary('/camel-catalog/index.json')).rejects.toThrow('not a catalog library');
  });

  it('rejects when the answer is a JSON null', async () => {
    stubCatalogFetch(() => Promise.resolve(new Response('null')));

    await expect(fetchCatalogLibrary('/camel-catalog/index.json')).rejects.toThrow('not a catalog library');
  });

  it('rejects when the request fails', async () => {
    stubCatalogFetch(() => Promise.reject(new Error('offline')));

    await expect(fetchCatalogLibrary('/camel-catalog/index.json')).rejects.toThrow('offline');
  });
});
