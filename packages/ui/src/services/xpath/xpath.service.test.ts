import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
} from '../../models/datamapper/document';
import { getShipOrderXsd } from '../../stubs/datamapper/data-mapper';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { XPathFunctionCatalogService } from './catalog/xpath-function-catalog.service';
import { XPathService } from './xpath.service';
import { FunctionGroup } from './xpath-model';

describe('XPathService', () => {
  describe('validate()', () => {
    it('should detect parse error', () => {
      const result = XPathService.validate('((');
      expect(result.hasErrors()).toBeTruthy();
    });

    it('should validate with empty string literal', () => {
      const result = XPathService.validate("/ns0:ShipOrder/ns0:OrderPerson != ''");
      expect(result.hasErrors()).toBeFalsy();
      expect(result.getExprNode()).toBeDefined();
    });

    it('should not get error with valid parenthesis', () => {
      let result = XPathService.validate('(/Hello)');
      expect(result.hasErrors()).toBeFalsy();
      result = XPathService.validate('((/Hello))');
      expect(result.hasErrors()).toBeFalsy();
    });

    it('should not get error with empty parenthesis', () => {
      let result = XPathService.validate('()');
      expect(result.hasErrors()).toBeFalsy();
      result = XPathService.validate('(())');
      expect(result.hasErrors()).toBeFalsy();
    });

    it.each([
      ['an empty function call', 'upper-case()'],
      ['a path in a function call', 'upper-case(/aaa/bbb/ccc)'],
      ['names starting with _', '/_a/@_b'],
    ])('should not get error with %s', (_description, expression) => {
      expect(XPathService.validate(expression).hasErrors()).toBeFalsy();
    });

    it('should warn on empty expression', () => {
      const result = XPathService.validate('');
      expect(result.hasErrors()).toBeFalsy();
      expect(result.hasWarnings()).toBeTruthy();
      expect(result.getWarnings()).toContain('Empty Expression');
    });
  });

  describe('toXPathString()', () => {
    it.each(['/ns0:Root/ns0:opt/@xsi:nil', '/Root/opt/@xsi:nil', '/Root/@ns0:code', '$param/ns0:Root/@ns0:code'])(
      'should round trip namespace-qualified attribute path %s',
      (xpath) => {
        const [path] = XPathService.extractReferencedFieldPaths(xpath);
        expect(XPathService.toXPathString(path)).toBe(xpath);
      },
    );

    it('should write an attribute:: axis step with namespace prefix as @prefix:name', () => {
      const [path] = XPathService.extractReferencedFieldPaths('/Root/attribute::xsi:nil');
      expect(XPathService.toXPathString(path)).toBe('/Root/@xsi:nil');
    });
  });

  describe('toAbsolutePath()', () => {
    it.each([
      ['/ns0:ShipOrder/*', 'ShipTo/Name', ['ShipOrder', '*', 'ShipTo', 'Name']],
      ['/ns0:ShipOrder/*', '../ShipTo', ['ShipOrder', 'ShipTo']],
      ['/ns0:Orders/*/ns0:Item', '../../ns0:Header', ['Orders', 'Header']],
      ['/ns0:ShipOrder', 'Item/*/../Title', ['ShipOrder', 'Item', 'Title']],
    ])('should join %s and %s through the wildcard step', (context, expression, expected) => {
      const [contextPath] = XPathService.extractReferencedFieldPaths(context);
      const [relativePath] = XPathService.extractReferencedFieldPaths(expression, contextPath);

      const absolutePath = XPathService.toAbsolutePath(relativePath);

      expect(absolutePath.pathSegments.map((segment) => segment.name)).toEqual(expected);
    });
  });

  describe('toPathExpression()', () => {
    let bodyDoc: IDocument;

    beforeEach(() => {
      const bodyDefinition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'shipOrder.xsd': getShipOrderXsd() },
      );
      bodyDoc = XmlSchemaDocumentService.createXmlSchemaDocument(bodyDefinition).document!;
    });

    it.each([
      ['/ShipOrder/*', ['ShipOrder'], '..'],
      ['/ShipOrder/*', ['ShipOrder', 'ShipTo'], '../ShipTo'],
      ['/ShipOrder/*/Name', ['ShipOrder', 'OrderPerson'], '../../OrderPerson'],
      ['/ShipOrder/*/Name', ['ShipOrder', '@OrderId'], '../../@OrderId'],
    ])('should step out of the context %s to reach %j', (context, fieldNames, expected) => {
      const [contextPath] = XPathService.extractReferencedFieldPaths(context);
      const source = fieldNames
        .slice(1)
        .reduce(
          (field, name) => field.fields.find((f) => (f.isAttribute ? `@${f.name}` : f.name) === name)!,
          bodyDoc.fields[0],
        );

      const result = XPathService.toPathExpression({}, source, contextPath);

      expect(XPathService.toXPathString(result)).toBe(expected);
    });
  });

  describe('getXPathFunctionDefinitions()', () => {
    afterEach(() => {
      XPathFunctionCatalogService.clear();
    });

    it('should return the loaded catalog instead of the built-in definitions', () => {
      const catalog = { [FunctionGroup.String]: [] };
      XPathFunctionCatalogService.setCatalog(catalog);

      expect(XPathService.getXPathFunctionDefinitions()).toBe(catalog);
    });
  });
});
