import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';

export const isCitrusCatalog = (catalog: CatalogLibraryEntry): boolean => catalog.runtime === 'Citrus';

/** The version without the `.redhat-…` build suffix: `4.20.0.redhat-00010` → `4.20.0` */
const withoutRedhatSuffix = (version: string): string => version.split('.redhat')[0];

/** The numbers of a version, in order: `4.23.0` → 4, 23, 0 */
const numbersOf = (version: string): number[] => version.split('.').map((part) => Number.parseInt(part, 10) || 0);

/** Sorts the higher version first, number by number */
const byVersionDescending = (first: string, second: string): number => {
  const firstNumbers = numbersOf(first);
  const secondNumbers = numbersOf(second);
  for (let index = 0; index < Math.max(firstNumbers.length, secondNumbers.length); index++) {
    const difference = (secondNumbers[index] ?? 0) - (firstNumbers[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
};

/** The catalog with the highest version, or `undefined` for an empty list; the first one wins a tie */
const withHighestVersion = (
  catalogs: CatalogLibraryEntry[],
  versionOf: (catalog: CatalogLibraryEntry) => string,
): CatalogLibraryEntry | undefined =>
  [...catalogs].sort((first, second) => byVersionDescending(versionOf(first), versionOf(second)))[0];

/** The catalogs that fit the open file: the Citrus ones for a test file, the others for any other file */
export const selectableCatalogsFor = (catalogs: CatalogLibraryEntry[], isTestFile: boolean): CatalogLibraryEntry[] =>
  catalogs.filter((catalog) => isCitrusCatalog(catalog) === isTestFile);

/**
 * The catalog to use when none was chosen, the same rule as `findCatalog` of the editor:
 * - a test file: the Citrus catalog with the highest version;
 * - any other file: the redhat Main catalog with the highest version (compared without its `.redhat…` suffix), else the
 *   Main catalog with the highest version.
 * It is `undefined` when nothing matches.
 */
export const findDefaultCatalog = (
  catalogs: CatalogLibraryEntry[],
  isTestFile: boolean,
): CatalogLibraryEntry | undefined => {
  if (isTestFile) return withHighestVersion(catalogs.filter(isCitrusCatalog), (catalog) => catalog.version);

  const redhatMainCatalogs = catalogs.filter(
    (catalog) => catalog.runtime === 'Main' && catalog.name.includes('redhat'),
  );
  if (redhatMainCatalogs.length > 0) {
    return withHighestVersion(redhatMainCatalogs, (catalog) => withoutRedhatSuffix(catalog.version));
  }
  return withHighestVersion(
    catalogs.filter((catalog) => catalog.runtime === 'Main'),
    (catalog) => catalog.version,
  );
};

/** The catalog with the saved name, or the default one when the name is empty or unknown */
export const resolveSelectedCatalog = (
  selectableCatalogs: CatalogLibraryEntry[],
  savedName: string,
  isTestFile: boolean,
): CatalogLibraryEntry | undefined =>
  selectableCatalogs.find((catalog) => catalog.name === savedName) ??
  findDefaultCatalog(selectableCatalogs, isTestFile);
