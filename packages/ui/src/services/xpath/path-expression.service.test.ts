import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
  IField,
} from '../../models/datamapper/document';
import { PathExpression, PathSegment, Predicate, PredicateOperator } from '../../models/datamapper/xpath';
import { getCartXsd, getShipOrderXsd } from '../../stubs/datamapper/data-mapper';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { PathExpressionService } from './path-expression.service';

const CHOICE_XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="Root">
    <xs:complexType>
      <xs:choice>
        <xs:element name="OptionA" type="xs:string"/>
        <xs:element name="OptionB" type="xs:string"/>
      </xs:choice>
    </xs:complexType>
  </xs:element>
</xs:schema>`;

function absolutePath(...segments: PathSegment[]): PathExpression {
  const path = new PathExpression();
  path.pathSegments = segments;
  return path;
}

function relativePath(...segments: PathSegment[]): PathExpression {
  const path = new PathExpression(undefined, true);
  path.pathSegments = segments;
  return path;
}

function inDocument(path: PathExpression, documentReferenceName: string): PathExpression {
  path.documentReferenceName = documentReferenceName;
  return path;
}

function attributePath(name: string): PathExpression {
  return relativePath(new PathSegment(name, true));
}

function pathWithPredicate(
  left: PathExpression | string,
  operator: PredicateOperator,
  right: PathExpression | string,
): PathExpression {
  return relativePath(new PathSegment('a', false, '', [new Predicate(left, operator, right)]));
}

function segments(...names: string[]): PathSegment[] {
  return names.map((name) => new PathSegment(name));
}

function createDocument(type: DocumentType, name: string, files: Record<string, string>): IDocument {
  const definition = new DocumentDefinition(type, DocumentDefinitionType.XML_SCHEMA, name, files);
  return XmlSchemaDocumentService.createXmlSchemaDocument(definition).document!;
}

function findField(parent: { fields: IField[] }, ...names: string[]): IField {
  let field = parent.fields.find((f) => f.name === names[0])!;
  for (const name of names.slice(1)) {
    field = field.fields.find((f) => f.name === name)!;
  }
  return field;
}

function findChoiceOptionA(): IField {
  const doc = createDocument(DocumentType.SOURCE_BODY, BODY_DOCUMENT_ID, { 'root.xsd': CHOICE_XSD });
  const choiceWrapper = findField(doc, 'Root').fields.find((f) => f.wrapperKind === 'choice')!;
  return findField(choiceWrapper, 'OptionA');
}

function segmentNames(path: PathExpression): string[] {
  return path.pathSegments.map((segment) => segment.name);
}

describe('PathExpressionService', () => {
  describe('matchPath()', () => {
    it.each([
      {
        left: 'a',
        leftPath: relativePath(new PathSegment('a')),
        right: '/a',
        rightPath: absolutePath(new PathSegment('a')),
        expected: false,
      },
      {
        left: 'a',
        leftPath: relativePath(new PathSegment('a')),
        right: 'a in $param1',
        rightPath: inDocument(relativePath(new PathSegment('a')), 'param1'),
        expected: false,
      },
      {
        left: 'a',
        leftPath: relativePath(new PathSegment('a')),
        right: 'a/b',
        rightPath: relativePath(...segments('a', 'b')),
        expected: false,
      },
      {
        left: 'ns0:a',
        leftPath: relativePath(new PathSegment('a', false, 'ns0')),
        right: 'ns0:b',
        rightPath: relativePath(new PathSegment('b', false, 'ns0')),
        expected: false,
      },
      {
        left: 'ns0:a',
        leftPath: relativePath(new PathSegment('a', false, 'ns0')),
        right: 'ns1:a',
        rightPath: relativePath(new PathSegment('a', false, 'ns1')),
        expected: false,
      },
      {
        left: 'ns0:a',
        leftPath: relativePath(new PathSegment('a', false, 'ns0')),
        right: '@ns0:a',
        rightPath: relativePath(new PathSegment('a', true, 'ns0')),
        expected: false,
      },
      {
        left: 'a',
        leftPath: relativePath(new PathSegment('a')),
        right: "a[@key = 'x']",
        rightPath: pathWithPredicate(attributePath('key'), PredicateOperator.Equal, 'x'),
        expected: false,
      },
      {
        left: "a[@key = 'x']",
        leftPath: pathWithPredicate(attributePath('key'), PredicateOperator.Equal, 'x'),
        right: "a[@key = 'x']",
        rightPath: pathWithPredicate(attributePath('key'), PredicateOperator.Equal, 'x'),
        expected: true,
      },
      {
        left: "a[@key = 'x']",
        leftPath: pathWithPredicate(attributePath('key'), PredicateOperator.Equal, 'x'),
        right: "a[@key != 'x']",
        rightPath: pathWithPredicate(attributePath('key'), PredicateOperator.NotEqual, 'x'),
        expected: false,
      },
      {
        left: "a[@key = 'x']",
        leftPath: pathWithPredicate(attributePath('key'), PredicateOperator.Equal, 'x'),
        right: "a['x' = @key]",
        rightPath: pathWithPredicate('x', PredicateOperator.Equal, attributePath('key')),
        expected: true,
      },
      {
        left: "a['x' = @key]",
        leftPath: pathWithPredicate('x', PredicateOperator.Equal, attributePath('key')),
        right: "a['x' = @key]",
        rightPath: pathWithPredicate('x', PredicateOperator.Equal, attributePath('key')),
        expected: true,
      },
      {
        left: 'a[@k = @j]',
        leftPath: pathWithPredicate(attributePath('k'), PredicateOperator.Equal, attributePath('j')),
        right: 'a[@j = @k]',
        rightPath: pathWithPredicate(attributePath('j'), PredicateOperator.Equal, attributePath('k')),
        expected: true,
      },
      {
        left: 'a[@k = @j]',
        leftPath: pathWithPredicate(attributePath('k'), PredicateOperator.Equal, attributePath('j')),
        right: 'a[@m = @n]',
        rightPath: pathWithPredicate(attributePath('m'), PredicateOperator.Equal, attributePath('n')),
        expected: false,
      },
      {
        left: "a['x' != 'y']",
        leftPath: pathWithPredicate('x', PredicateOperator.NotEqual, 'y'),
        right: "a['z' != 'w']",
        rightPath: pathWithPredicate('z', PredicateOperator.NotEqual, 'w'),
        expected: false,
      },
    ])('should return $expected for $left and $right in either order', ({ leftPath, rightPath, expected }) => {
      expect(PathExpressionService.matchPath(leftPath, rightPath)).toBe(expected);
      expect(PathExpressionService.matchPath(rightPath, leftPath)).toBe(expected);
    });
  });

  describe('toPathExpression()', () => {
    let bodyDoc: IDocument;
    let cart2Doc: IDocument;

    beforeEach(() => {
      bodyDoc = createDocument(DocumentType.SOURCE_BODY, BODY_DOCUMENT_ID, { 'shipOrder.xsd': getShipOrderXsd() });
      cart2Doc = createDocument(DocumentType.PARAM, 'Cart2', { 'cart.xsd': getCartXsd() });
    });

    it('should generate relative path when source and context are from same document', () => {
      const contextPath = absolutePath(...segments('ShipOrder', 'Item'));

      const result = PathExpressionService.toPathExpression(
        {},
        findField(bodyDoc, 'ShipOrder', 'Item', 'Title'),
        contextPath,
      );

      expect(result.isRelative).toBe(true);
      expect(result.documentReferenceName).toBeUndefined();
      expect(segmentNames(result)).toEqual(['Title']);
    });

    it('should generate absolute path when source and context are from different documents', () => {
      const contextPath = absolutePath(...segments('ShipOrder', 'Item'));

      const result = PathExpressionService.toPathExpression(
        {},
        findField(cart2Doc, 'Cart', 'Item', 'Note'),
        contextPath,
      );

      expect(result.isRelative).toBeFalsy();
      expect(result.documentReferenceName).toBe('Cart2');
      expect(segmentNames(result)).toEqual(['Cart', 'Item', 'Note']);
    });

    it('should generate absolute path when context is from param and source is from body', () => {
      const contextPath = inDocument(absolutePath(...segments('Cart', 'Item')), 'Cart1');

      const result = PathExpressionService.toPathExpression(
        {},
        findField(bodyDoc, 'ShipOrder', 'OrderPerson'),
        contextPath,
      );

      expect(result.isRelative).toBeFalsy();
      expect(result.documentReferenceName).toBeUndefined();
      expect(segmentNames(result)).toEqual(['ShipOrder', 'OrderPerson']);
    });

    it('should exclude choice wrapper fields from generated XPath', () => {
      const result = PathExpressionService.toPathExpression({}, findChoiceOptionA());

      expect(segmentNames(result)).toEqual(['Root', 'OptionA']);
    });

    it('should exclude choice wrapper fields from relative XPath when context path is provided', () => {
      const contextPath = absolutePath(...segments('Root'));

      const result = PathExpressionService.toPathExpression({}, findChoiceOptionA(), contextPath);

      expect(result.isRelative).toBe(true);
      expect(segmentNames(result)).toEqual(['OptionA']);
    });
  });

  describe('toXPathString()', () => {
    it.each([
      { description: 'with document reference', path: inDocument(absolutePath(), 'Account-x'), expected: '$Account-x' },
      {
        description: 'with predicates',
        path: absolutePath(
          new PathSegment('Element', false, '', [
            new Predicate(attributePath('key'), PredicateOperator.Equal, 'value'),
          ]),
        ),
        expected: "/Element[@key='value']",
      },
      {
        description: 'with multiple predicates using and',
        path: absolutePath(
          new PathSegment('Element', false, '', [
            new Predicate(attributePath('key1'), PredicateOperator.Equal, 'value1'),
            new Predicate(attributePath('key2'), PredicateOperator.Equal, 'value2'),
          ]),
        ),
        expected: "/Element[@key1='value1' and @key2='value2']",
      },
      {
        description: 'with PathExpression in predicate',
        path: absolutePath(
          new PathSegment('Element', false, '', [
            new Predicate(relativePath(new PathSegment('OtherElement')), PredicateOperator.Equal, 'value'),
          ]),
        ),
        expected: "/Element[OtherElement='value']",
      },
      {
        description: 'with a string left operand',
        path: absolutePath(
          new PathSegment('a', false, '', [new Predicate('x', PredicateOperator.Equal, attributePath('key'))]),
        ),
        expected: "/a['x'=@key]",
      },
      {
        description: 'with path operands on both sides',
        path: absolutePath(
          new PathSegment('a', false, '', [
            new Predicate(attributePath('k'), PredicateOperator.Equal, attributePath('j')),
          ]),
        ),
        expected: '/a[@k=@j]',
      },
      {
        description: 'with namespace prefix',
        path: absolutePath(new PathSegment('Element', false, 'ns0')),
        expected: '/ns0:Element',
      },
      {
        description: 'with attribute',
        path: absolutePath(new PathSegment('attr', true, 'ns0')),
        expected: '/@ns0:attr',
      },
      {
        description: 'with attribute without namespace prefix',
        path: absolutePath(new PathSegment('Root', false, 'ns0'), new PathSegment('attr', true)),
        expected: '/ns0:Root/@attr',
      },
      { description: 'as context item for empty relative path', path: relativePath(), expected: '.' },
      {
        description: 'without document reference for relative path',
        path: inDocument(relativePath(new PathSegment('Element')), 'param1'),
        expected: 'Element',
      },
      {
        description: 'with document reference and slash separator for absolute path',
        path: inDocument(absolutePath(new PathSegment('Element')), 'param1'),
        expected: '$param1/Element',
      },
    ])('should generate XPath $description', ({ path, expected }) => {
      expect(PathExpressionService.toXPathString(path)).toBe(expected);
    });
  });

  describe('toAbsolutePath()', () => {
    it('should return same path if already absolute', () => {
      const path = absolutePath(...segments('Root', 'Element'));

      const result = PathExpressionService.toAbsolutePath(path);

      expect(result).toBe(path);
      expect(segmentNames(result)).toEqual(['Root', 'Element']);
    });

    it('should normalize the parent references of an absolute path', () => {
      const path = inDocument(absolutePath(...segments('Root', 'Item', '..')), 'param1');

      const result = PathExpressionService.toAbsolutePath(path);

      expect(result).not.toBe(path);
      expect(result.isRelative).toBe(false);
      expect(result.documentReferenceName).toBe('param1');
      expect(segmentNames(result)).toEqual(['Root']);
    });

    it('should resolve a relative path without a context path from the document root', () => {
      const path = relativePath(...segments('Root', '..', 'Other'));

      const result = PathExpressionService.toAbsolutePath(path);

      expect(result).not.toBe(path);
      expect(result.isRelative).toBe(false);
      expect(segmentNames(result)).toEqual(['Other']);
    });

    it.each([
      {
        description: 'relative path with parent references',
        context: ['Root', 'Parent', 'Current'],
        relative: ['..', 'Sibling'],
        expected: ['Root', 'Parent', 'Sibling'],
      },
      {
        description: 'relative path with multiple parent references',
        context: ['A', 'B', 'C'],
        relative: ['..', '..', 'D'],
        expected: ['A', 'D'],
      },
    ])('should convert $description', ({ context, relative, expected }) => {
      const path = new PathExpression(absolutePath(...segments(...context)));
      path.pathSegments = segments(...relative);

      expect(segmentNames(PathExpressionService.toAbsolutePath(path))).toEqual(expected);
    });

    it('should propagate documentReferenceName from nested context paths', () => {
      const rootContext = inDocument(absolutePath(...segments('Root')), 'param1');
      const nestedContext = new PathExpression(rootContext);
      nestedContext.pathSegments = segments('Nested');
      const path = new PathExpression(nestedContext);
      path.pathSegments = segments('Field');

      const result = PathExpressionService.toAbsolutePath(path);

      expect(result.documentReferenceName).toBe('param1');
      expect(segmentNames(result)).toEqual(['Root', 'Nested', 'Field']);
    });
  });

  describe('toSegmentString()', () => {
    it.each([
      {
        description: 'plain element',
        namespaceMap: {},
        name: 'Order',
        namespaceURI: '',
        isAttribute: false,
        predicates: [],
        expected: 'Order',
      },
      {
        description: 'prefixed element',
        namespaceMap: { ns0: 'urn:example' },
        name: 'Item',
        namespaceURI: 'urn:example',
        isAttribute: false,
        predicates: [],
        expected: 'ns0:Item',
      },
      {
        description: 'prefixed attribute',
        namespaceMap: { ns0: 'urn:example' },
        name: 'id',
        namespaceURI: 'urn:example',
        isAttribute: true,
        predicates: [],
        expected: '@ns0:id',
      },
    ])('should format $description', ({ namespaceMap, name, namespaceURI, isAttribute, predicates, expected }) => {
      expect(PathExpressionService.toSegmentString(namespaceMap, name, namespaceURI, isAttribute, predicates)).toBe(
        expected,
      );
    });
  });

  describe('addSource()', () => {
    it.each([
      { description: 'to empty expression', expression: '', field: 'Field', expected: '/Field' },
      {
        description: 'to existing expression with comma',
        expression: '/Field1',
        field: 'Field2',
        expected: '/Field1, /Field2',
      },
    ])('should add source $description', ({ expression, field, expected }) => {
      expect(PathExpressionService.addSource(expression, absolutePath(new PathSegment(field)))).toBe(expected);
    });
  });
});
