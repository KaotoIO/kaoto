import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';
import { describe, expect, it } from 'vitest';

import { CATALOG_LIBRARY } from '../../test/catalog-library';
import {
  findDefaultCatalog,
  isCitrusCatalog,
  resolveSelectedCatalog,
  selectableCatalogsFor,
} from './catalog-selection';

const entry = (name: string, version: string, runtime: string): CatalogLibraryEntry => ({
  name,
  version,
  runtime,
  fileName: `${name}.json`,
});

const { definitions } = CATALOG_LIBRARY;
const names = (entries: CatalogLibraryEntry[]) => entries.map(({ name }) => name);

describe('catalog selection', () => {
  describe('isCitrusCatalog', () => {
    it('is true for a Citrus catalog only', () => {
      expect(isCitrusCatalog(entry('Citrus 4.9.0', '4.9.0', 'Citrus'))).toBe(true);
      expect(isCitrusCatalog(entry('Camel Main 4.23.0', '4.23.0', 'Main'))).toBe(false);
    });
  });

  describe('selectableCatalogsFor', () => {
    it('lists the Citrus catalogs for a test file', () => {
      expect(names(selectableCatalogsFor(definitions, true))).toEqual(['Citrus 4.8.0', 'Citrus 4.9.0']);
    });

    it('lists the other catalogs for any other file', () => {
      expect(names(selectableCatalogsFor(definitions, false))).toEqual([
        'Camel Main 4.18.3.redhat-00005',
        'Camel Main 4.20.0.redhat-00010',
        'Camel Main 4.23.0',
        'Camel Quarkus 3.20.0',
      ]);
    });
  });

  describe('findDefaultCatalog', () => {
    it('picks the highest redhat Main catalog for an integration, compared without the redhat suffix', () => {
      expect(findDefaultCatalog(definitions, false)?.name).toBe('Camel Main 4.20.0.redhat-00010');
    });

    it('compares the versions number by number', () => {
      const catalogs = [
        entry('Camel Main 4.9.0.redhat-00001', '4.9.0.redhat-00001', 'Main'),
        entry('Camel Main 4.18.0.redhat-00001', '4.18.0.redhat-00001', 'Main'),
      ];

      expect(findDefaultCatalog(catalogs, false)?.name).toBe('Camel Main 4.18.0.redhat-00001');
    });

    it('handles identical versions, versions of different lengths, and non-numeric parts', () => {
      const catalogs = [
        entry('Main 4.18', '4.18', 'Main'),
        entry('Main 4.18.1', '4.18.1', 'Main'),
        entry('Main 4.18.a', '4.18.a', 'Main'),
        entry('Main 4.18.1.1', '4.18.1.1', 'Main'),
        entry('Main 4.18.1.2.3', '4.18.1.2.3', 'Main'),
      ];

      expect(findDefaultCatalog(catalogs, false)?.name).toBe('Main 4.18.1.2.3');

      // Test with reversed order and different lengths to cover firstNumbers/secondNumbers being undefined
      const reversedCatalogs = [
        entry('Main 4.18.1.2.3', '4.18.1.2.3', 'Main'),
        entry('Main 4.18.1.1', '4.18.1.1', 'Main'),
        entry('Main 4.18.1', '4.18.1', 'Main'),
        entry('Main 4.18', '4.18', 'Main'),
      ];
      expect(findDefaultCatalog(reversedCatalogs, false)?.name).toBe('Main 4.18.1.2.3');
    });

    it('falls back to the highest Main catalog when there is no redhat one', () => {
      const catalogs = [
        entry('Camel Main 4.9.0', '4.9.0', 'Main'),
        entry('Camel Main 4.23.0', '4.23.0', 'Main'),
        entry('Camel Quarkus 3.20.0', '3.20.0', 'Quarkus'),
      ];

      expect(findDefaultCatalog(catalogs, false)?.name).toBe('Camel Main 4.23.0');
    });

    it('finds nothing for an integration when there is no Main catalog', () => {
      expect(findDefaultCatalog([entry('Camel Quarkus 3.20.0', '3.20.0', 'Quarkus')], false)).toBeUndefined();
    });

    it('picks the highest Citrus catalog for a test file', () => {
      expect(findDefaultCatalog(definitions, true)?.name).toBe('Citrus 4.9.0');
    });

    it('finds nothing for a test file when there is no Citrus catalog', () => {
      expect(findDefaultCatalog(selectableCatalogsFor(definitions, false), true)).toBeUndefined();
    });
  });

  describe('resolveSelectedCatalog', () => {
    const integrationCatalogs = selectableCatalogsFor(definitions, false);

    it('picks the catalog with the saved name', () => {
      expect(resolveSelectedCatalog(integrationCatalogs, 'Camel Main 4.23.0', false)?.name).toBe('Camel Main 4.23.0');
    });

    it.each([
      ['empty', ''],
      ['unknown', 'Camel Main 1.0.0'],
    ])('falls back to the default when the saved name is %s', (_label, savedName) => {
      expect(resolveSelectedCatalog(integrationCatalogs, savedName, false)?.name).toBe(
        'Camel Main 4.20.0.redhat-00010',
      );
    });

    it('finds nothing when there is no catalog at all', () => {
      expect(resolveSelectedCatalog([], 'Camel Main 4.23.0', false)).toBeUndefined();
    });
  });
});
