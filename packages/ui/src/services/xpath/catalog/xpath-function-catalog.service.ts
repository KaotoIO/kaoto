import { IFunctionDefinition } from '../../../models/datamapper/mapping';
import { XPATH_2_0_FUNCTIONS } from '../2.0/xpath-2.0-functions';
import { FunctionGroup } from '../xpath-model';

/**
 * Static store for the converted XPath/XSLT function catalog loaded from {@link @kaoto/camel-catalog}.
 * Populated by {@link fetchXsltXPathFunctions} at startup. {@link getFunctionDefinitions} returns it, or the
 * built-in XPath 2.0 definitions while it is unavailable; `XPathService` is the public entry point for reading it.
 */
export class XPathFunctionCatalogService {
  private static catalog: Partial<Record<FunctionGroup, IFunctionDefinition[]>> | undefined;

  static setCatalog(catalog: Partial<Record<FunctionGroup, IFunctionDefinition[]>>): void {
    this.catalog = catalog;
  }

  static getCatalog(): Partial<Record<FunctionGroup, IFunctionDefinition[]>> | undefined {
    return this.catalog;
  }

  /**
   * Gets all XPath function definitions grouped by function category
   * @returns record of function definitions organized by function group
   */
  static getFunctionDefinitions(): Partial<Record<FunctionGroup, IFunctionDefinition[]>> {
    return XPathFunctionCatalogService.getCatalog() ?? XPATH_2_0_FUNCTIONS;
  }

  static clear(): void {
    this.catalog = undefined;
  }
}
