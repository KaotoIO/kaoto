import { CatalogLibrary } from '@kaoto/camel-catalog/types';

const isCatalogLibraryEntry = (entry: unknown): boolean =>
  typeof entry === 'object' &&
  entry !== null &&
  ['name', 'version', 'runtime'].every((field) => typeof (entry as Record<string, unknown>)[field] === 'string');

/** Fetches the `index.json` of the catalogs; rejects when the request fails or the answer is not a catalog library */
export const fetchCatalogLibrary = async (catalogUrl: string, signal?: AbortSignal): Promise<CatalogLibrary> => {
  const response = await fetch(catalogUrl, { signal });
  if (!response.ok) throw new Error(`The catalogs could not be loaded from ${catalogUrl} (${response.status})`);

  const library = (await response.json()) as Partial<CatalogLibrary> | null;
  if (!Array.isArray(library?.definitions) || !library.definitions.every(isCatalogLibraryEntry))
    throw new Error(`${catalogUrl} is not a catalog library`);
  return library as CatalogLibrary;
};
