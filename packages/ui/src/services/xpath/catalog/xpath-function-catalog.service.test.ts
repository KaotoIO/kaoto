import { XPATH_2_0_FUNCTIONS } from '../2.0/xpath-2.0-functions';
import { FunctionGroup } from '../xpath-model';
import { XPathFunctionCatalogService } from './xpath-function-catalog.service';

describe('XPathFunctionCatalogService', () => {
  afterEach(() => {
    XPathFunctionCatalogService.clear();
  });

  it('should return undefined when no catalog is set', () => {
    expect(XPathFunctionCatalogService.getCatalog()).toBeUndefined();
  });

  it('should store and retrieve a catalog', () => {
    const catalog = {
      [FunctionGroup.String]: [
        {
          name: 'concat',
          displayName: 'Concatenate',
          description: 'Concatenates strings',
          returnType: 'string' as never,
          arguments: [],
        },
      ],
    };
    XPathFunctionCatalogService.setCatalog(catalog);
    expect(XPathFunctionCatalogService.getCatalog()).toBe(catalog);
  });

  it('should clear the catalog', () => {
    XPathFunctionCatalogService.setCatalog({});
    XPathFunctionCatalogService.clear();
    expect(XPathFunctionCatalogService.getCatalog()).toBeUndefined();
  });

  describe('getFunctionDefinitions()', () => {
    it('should return the built-in XPath 2.0 definitions when no catalog is loaded', () => {
      const functionDefs = XPathFunctionCatalogService.getFunctionDefinitions();
      expect(functionDefs).toBe(XPATH_2_0_FUNCTIONS);
      expect(Object.keys(functionDefs).length).toBeGreaterThan(9);
    });

    it('should return the loaded catalog instead of the built-in definitions', () => {
      const catalog = { [FunctionGroup.String]: [] };
      XPathFunctionCatalogService.setCatalog(catalog);
      expect(XPathFunctionCatalogService.getFunctionDefinitions()).toBe(catalog);
    });
  });
});
