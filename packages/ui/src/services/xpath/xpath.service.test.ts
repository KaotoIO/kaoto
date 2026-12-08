import { PathExpression, PathSegment } from '../../models/datamapper';
import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
} from '../../models/datamapper/document';
import { XPathOutputKind } from '../../models/datamapper/xpath';
import { getShipOrderXsd } from '../../stubs/datamapper/data-mapper';
import { NODE_SHAPE_EXPRESSIONS, tokenCoverageExpressions } from '../../stubs/datamapper/xpath-expressions';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { XPath2Parser } from './2.0/xpath-2.0-parser';
import { XPathNodeType } from './syntaxtree/xpath-syntaxtree-model';
import { XPathUtil } from './syntaxtree/xpath-syntaxtree-util';
import { XPathService } from './xpath.service';

describe('XPathService', () => {
  describe('getOutputKind()', () => {
    it.each([
      ['@*'],
      ['attribute::*'],
      ['@node()'],
      ['@OrderId'],
      ['/ns0:ShipOrder/@*[. != ""]'],
      ['/ns0:ShipOrder/(@a | @b)'],
      ['if (c) then @OrderId else ()'],
      ['@a intersect b'],
      ['/ns0:ShipOrder/@*/.'],
      ['@a treat as attribute()'],
      ['namespace::*'],
      ['/ns0:ShipOrder/namespace::p'],
    ])('should classify %s as writing attributes only', (expression) => {
      expect(XPathService.getOutputKind(expression)).toBe(XPathOutputKind.ATTRIBUTES);
    });

    it.each([
      ['src/@* | src/node()'],
      ['@OrderId | ns0:OrderPerson'],
      ['/ns0:ShipOrder/(@OrderId | ns0:OrderPerson)'],
      ['(@a, b)'],
      ['if (c) then @a else b'],
      ['@OrderId | $v'],
      ["@*, 'text'"],
      ['if (c) then some $x in X satisfies $x else @a'],
      ['@a, for $x in X return $x'],
      ['namespace::* | node()'],
    ])('should classify %s as writing attributes and children', (expression) => {
      expect(XPathService.getOutputKind(expression)).toBe(XPathOutputKind.ATTRIBUTES_AND_CHILDREN);
    });

    it.each([
      ['@OrderId/..'],
      ["Item[@type = 'a']"],
      ['string(@OrderId)'],
      ['node()'],
      ['$v'],
      ['current-group()'],
      ['/'],
      ['/ns0:ShipOrder/ns0:OrderPerson'],
      ['-@a'],
      ['+@a'],
      ['@a cast as xs:string'],
      ['@a castable as xs:string'],
      ['@a instance of attribute()'],
      ['@a to 7'],
      ['@a castable as xs:integer and @b'],
      ['@b or @a castable as xs:integer'],
      ['@a idiv 2 | @b'],
      ['@a << @b'],
      ['@a >> @b | @c'],
      ['@a is @b'],
      ['some $x in @* satisfies $x'],
      ['every $x in @* satisfies $x'],
    ])('should classify %s as writing children', (expression) => {
      expect(XPathService.getOutputKind(expression)).toBe(XPathOutputKind.CHILDREN);
    });

    it.each([['()'], ['if (c) then () else ()'], ['/ns0:ShipOrder/()']])(
      'should classify %s as writing nothing',
      (expression) => {
        expect(XPathService.getOutputKind(expression)).toBe(XPathOutputKind.EMPTY);
      },
    );

    it('should read a for expression as children even when it returns attributes, a known gap', () => {
      expect(XPathService.getOutputKind('for $a in @* return $a')).toBe(XPathOutputKind.CHILDREN);
    });

    it('should resolve the context item through the callback', () => {
      expect(XPathService.getOutputKind('.', () => XPathOutputKind.ATTRIBUTES)).toBe(XPathOutputKind.ATTRIBUTES);
      expect(XPathService.getOutputKind('self::node()', () => XPathOutputKind.ATTRIBUTES)).toBe(
        XPathOutputKind.ATTRIBUTES,
      );
      expect(XPathService.getOutputKind('.', () => XPathOutputKind.CHILDREN)).toBe(XPathOutputKind.CHILDREN);
    });

    it('should treat the context item as children without a callback', () => {
      expect(XPathService.getOutputKind('.')).toBe(XPathOutputKind.CHILDREN);
    });

    it('should give CHILDREN for an unparsable expression', () => {
      expect(XPathService.getOutputKind('/ns0:ShipOrder/(')).toBe(XPathOutputKind.CHILDREN);
    });

    it('should classify an attribute starting with _ as attributes', () => {
      expect(XPathService.getOutputKind('@_id')).toBe(XPathOutputKind.ATTRIBUTES);
    });
  });

  describe('combineOutputKinds()', () => {
    const { EMPTY, CHILDREN, ATTRIBUTES, ATTRIBUTES_AND_CHILDREN } = XPathOutputKind;

    it.each<[XPathOutputKind, XPathOutputKind, XPathOutputKind]>([
      [EMPTY, EMPTY, EMPTY],
      [EMPTY, CHILDREN, CHILDREN],
      [EMPTY, ATTRIBUTES, ATTRIBUTES],
      [EMPTY, ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN],
      [CHILDREN, CHILDREN, CHILDREN],
      [CHILDREN, ATTRIBUTES, ATTRIBUTES_AND_CHILDREN],
      [CHILDREN, ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN],
      [ATTRIBUTES, ATTRIBUTES, ATTRIBUTES],
      [ATTRIBUTES, ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN],
      [ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN],
    ])('should combine %s and %s into %s, in either order', (left, right, expected) => {
      expect(XPathService.combineOutputKinds([left, right])).toBe(expected);
      expect(XPathService.combineOutputKinds([right, left])).toBe(expected);
    });

    it.each<XPathOutputKind>([EMPTY, CHILDREN, ATTRIBUTES, ATTRIBUTES_AND_CHILDREN])(
      'should keep a lone %s',
      (kind) => {
        expect(XPathService.combineOutputKinds([kind])).toBe(kind);
      },
    );

    it('should give EMPTY for no parts', () => {
      expect(XPathService.combineOutputKinds([])).toBe(EMPTY);
    });
  });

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

  describe('extractFieldPaths()', () => {
    it.each([['/aaa/@id cast as xs:string'], ['-/aaa/@id'], ['/aaa/@id to 7']])(
      'should still extract the path inside %s',
      (expression) => {
        const paths = XPathService.extractFieldPaths(expression);

        expect(paths[0].pathSegments.map((segment) => segment.name)).toEqual(['aaa', 'id']);
      },
    );

    it.each([
      ['string(-/aaa/@id + /aaa/bbb)'],
      ['/aaa/@id castable as xs:integer and /aaa/bbb'],
      ['/aaa/bbb or /aaa/@id castable as xs:integer'],
    ])('should extract both paths of %s', (expression) => {
      const paths = XPathService.extractFieldPaths(expression);

      expect(paths.map((path) => path.pathSegments.map((segment) => segment.name))).toEqual(
        expect.arrayContaining([
          ['aaa', 'id'],
          ['aaa', 'bbb'],
        ]),
      );
      expect(paths).toHaveLength(2);
    });

    it.each([
      ['/aaa * /bbb > /ccc'],
      ['/aaa + /bbb - /ccc != 0'],
      ['/aaa = /bbb + /ccc'],
      ["/aaa = 'x' | /bbb | /ccc"],
      ['not(/aaa = /bbb and /ccc)'],
      ['concat(/aaa idiv /bbb, /ccc)'],
      ['/aaa << /bbb | /ccc'],
      ['/aaa >> /bbb | /ccc'],
      ['if (/aaa * /bbb > 100) then /ccc else 0'],
      ['string(/aaa | /bbb to /ccc)'],
      ['string((/aaa) + /bbb - /ccc)'],
      ['string(/aaa | /bbb + /ccc)'],
      ["concat(if (/aaa = /bbb) then /ccc else '', 'x')"],
    ])('should extract every path of %s', (expression) => {
      const paths = XPathService.extractFieldPaths(expression);

      expect(paths.map((path) => path.pathSegments.map((segment) => segment.name))).toEqual(
        expect.arrayContaining([['aaa'], ['bbb'], ['ccc']]),
      );
      expect(paths).toHaveLength(3);
    });

    it.each([
      ['/ns0:ShipOrder/@*', ['ShipOrder', '@*']],
      ['/ns0:ShipOrder/attribute::*', ['ShipOrder', '@*']],
      ['/ns0:ShipOrder/*', ['ShipOrder', '*']],
      ['/ns0:ShipOrder/ns0:*', ['ShipOrder', '*']],
      ['/ns0:ShipOrder/*:ShipTo', ['ShipOrder', '*']],
      ['/ns0:ShipOrder/*/Name', ['ShipOrder', '*', 'Name']],
    ])('should keep the wildcard of %s as a step', (expression, expected) => {
      const [path] = XPathService.extractFieldPaths(expression);

      expect(path.pathSegments.map(({ name, isAttribute }) => (isAttribute ? `@${name}` : name))).toEqual(expected);
      expect(path.pathSegments.map((segment) => segment.isWildcard)).toEqual(
        expected.map((name) => name.includes('*')),
      );
    });

    it('should extract field paths from AST', () => {
      const paths = XPathService.extractFieldPaths('/aaa/bbb/ccc');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBeUndefined();
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
      expect(paths[0].pathSegments[2].name).toBe('ccc');
    });

    it('should resolve the explicit attribute axis to the same segment as the @ shorthand', () => {
      const abbreviated = XPathService.extractFieldPaths('/aaa/@id');
      const explicit = XPathService.extractFieldPaths('/aaa/attribute::id');

      expect(explicit).toHaveLength(1);
      expect(explicit[0].pathSegments).toHaveLength(2);
      const explicitLeaf = explicit[0].pathSegments[1];
      expect(explicitLeaf.name).toBe('id');
      // Without this the segment describes an element named `id` and field matching looks up
      // the wrong thing, even though isSimplePath accepts the expression.
      expect(explicitLeaf.isAttribute).toBe(true);
      expect(explicitLeaf.isAttribute).toBe(abbreviated[0].pathSegments[1].isAttribute);
    });

    it('should extract param field from AST', () => {
      const paths = XPathService.extractFieldPaths('$param1/aaa/bbb/ccc');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBe('param1');
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
      expect(paths[0].pathSegments[2].name).toBe('ccc');
    });

    it('should extract fields from function calls', () => {
      const paths = XPathService.extractFieldPaths('upper-case(/aaa/bbb/ddd)');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBeUndefined();
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
      expect(paths[0].pathSegments[2].name).toBe('ddd');
    });

    it('should extract fields from nested function calls', () => {
      const paths = XPathService.extractFieldPaths(
        'concatenate(/aaa/bbb/ccc, upper-case(aaa/bbb/ddd), lower-case($param1/eee/fff))',
      );
      expect(paths).toHaveLength(3);

      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBeUndefined();
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
      expect(paths[0].pathSegments[2].name).toBe('ccc');

      expect(paths[1].isRelative).toBeTruthy();
      expect(paths[1].documentReferenceName).toBeUndefined();
      expect(paths[1].pathSegments).toHaveLength(3);
      expect(paths[1].pathSegments[0].name).toBe('aaa');
      expect(paths[1].pathSegments[1].name).toBe('bbb');
      expect(paths[1].pathSegments[2].name).toBe('ddd');

      expect(paths[2].isRelative).toBeFalsy();
      expect(paths[2].documentReferenceName).toBe('param1');
      expect(paths[2].pathSegments).toHaveLength(2);
      expect(paths[2].pathSegments[0].name).toBe('eee');
      expect(paths[2].pathSegments[1].name).toBe('fff');
    });

    it('should extract field paths with relative parent reference', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments = [new PathSegment('Org', false), new PathSegment('Person'), new PathSegment('Emails')];

      const paths = XPathService.extractFieldPaths('../Name', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[1].name).toBe('Name');
    });

    it.each([
      { expression: '$param1/Item/../Name', documentReferenceName: 'param1' },
      { expression: './Item/../Name', documentReferenceName: undefined },
    ])('should keep the parent reference in $expression', ({ expression, documentReferenceName }) => {
      const paths = XPathService.extractFieldPaths(expression);

      expect(paths).toHaveLength(1);
      expect(paths[0].documentReferenceName).toBe(documentReferenceName);
      expect(paths[0].pathSegments.map((segment) => segment.name)).toEqual(['Item', '..', 'Name']);
    });

    it('should extract field path with ContextItemExpr (.)', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments = [new PathSegment('Org', false), new PathSegment('Person'), new PathSegment('Email')];

      const paths = XPathService.extractFieldPaths('.', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[2].name).toBe('Email');
    });

    it('should extract primitive source body', () => {
      const paths = XPathService.extractFieldPaths('.');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBeUndefined();
      expect(paths[0].pathSegments).toHaveLength(0);
    });

    it('should extract from number formula', () => {
      const paths = XPathService.extractFieldPaths(
        'round(100*(PO1/PO1-04 * PO1/PO1-02 * .10 + (PO1/PO1-04 * PO1/PO1-02))) div 100',
      );
      expect(paths).toHaveLength(2);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].documentReferenceName).toBeUndefined();
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[0].name).toBe('PO1');
      expect(paths[0].pathSegments[1].name).toBe('PO1-04');

      expect(paths[1].isRelative).toBeTruthy();
      expect(paths[1].documentReferenceName).toBeUndefined();
      expect(paths[1].pathSegments).toHaveLength(2);
      expect(paths[1].pathSegments[0].name).toBe('PO1');
      expect(paths[1].pathSegments[1].name).toBe('PO1-02');
    });

    it('should extract indexed collection', () => {
      const paths = XPathService.extractFieldPaths('/ns0:ShipOrder/Item[0]/Title');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
    });

    it('should extract field paths from current() function in predicate', () => {
      const paths = XPathService.extractFieldPaths('Sub[current()/Sub/Typ="5032"]');
      expect(paths.length).toBeGreaterThan(0);

      const mainPath = paths.find((p) => p.pathSegments.length === 1 && p.pathSegments[0].name === 'Sub');
      expect(mainPath).toBeDefined();
      expect(mainPath?.pathSegments[0].predicates.length).toBe(1);
    });

    it('should generate context item expression for empty relative path', () => {
      const emptyRelativePath = new PathExpression();
      emptyRelativePath.isRelative = true;
      emptyRelativePath.pathSegments = [];

      const xpathString = XPathService.toXPathString(emptyRelativePath);
      expect(xpathString).toBe('.');
    });

    it('should extract field paths from empty parenthesized expression', () => {
      const paths = XPathService.extractFieldPaths('()');
      expect(paths).toHaveLength(0);
    });

    it('should extract field paths from nested parenthesized expression', () => {
      const paths = XPathService.extractFieldPaths('((/aaa/bbb))');
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
    });

    it('should extract field paths from context item in parentheses', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments = [new PathSegment('Root'), new PathSegment('Element')];
      const paths = XPathService.extractFieldPaths('(.)', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[0].name).toBe('Root');
      expect(paths[0].pathSegments[1].name).toBe('Element');
    });

    it('should extract field paths with predicates containing PathExpression', () => {
      const paths = XPathService.extractFieldPaths('/Root/Element[@key=../OtherElement]');
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[1].predicates).toHaveLength(1);
    });

    it('should extract absolute path without leading slash when relative', () => {
      const paths = XPathService.extractFieldPaths('aaa');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(1);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
    });

    it('should extract path with current() without context path i.e. from root', () => {
      let paths = XPathService.extractFieldPaths('current()/Price');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(1);
      expect(paths[0].pathSegments[0].name).toBe('Price');

      paths = XPathService.extractFieldPaths('current()/../Price');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[1].name).toBe('Price');
    });

    it('should extract path with current() with context path', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments = [new PathSegment('Root'), new PathSegment('Element')];
      let paths = XPathService.extractFieldPaths('current()/Price', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(1);
      expect(paths[0].pathSegments[0].name).toBe('Price');

      paths = XPathService.extractFieldPaths('current()/../Price', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[1].name).toBe('Price');
    });

    describe('should extract field paths with reserved keyword', () => {
      it('to', () => {
        const paths = XPathService.extractFieldPaths('/note/to');
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('note');
        expect(paths[0].pathSegments[1].name).toBe('to');
      });

      it('item', () => {
        const paths = XPathService.extractFieldPaths('/items/item/title');
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(3);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[2].name).toBe('title');
      });

      it('to as a variable name', () => {
        const paths = XPathService.extractFieldPaths('$to/address');
        expect(paths).toHaveLength(1);
        expect(paths[0].documentReferenceName).toBe('to');
        expect(paths[0].pathSegments).toHaveLength(1);
        expect(paths[0].pathSegments[0].name).toBe('address');
      });

      it('in predicate', () => {
        let paths = XPathService.extractFieldPaths("/items/item[to='me']");
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[1].predicates).toHaveLength(1);
        let predicate = paths[0].pathSegments[1].predicates[0];
        expect(predicate.left).toBeInstanceOf(PathExpression);
        expect((predicate.left as PathExpression).pathSegments[0].name).toBe('to');
        expect(predicate.right).toBe('me');

        paths = XPathService.extractFieldPaths("/items/item[item='some']");
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[1].predicates).toHaveLength(1);
        predicate = paths[0].pathSegments[1].predicates[0];
        expect(predicate.left).toBeInstanceOf(PathExpression);
        expect((predicate.left as PathExpression).pathSegments[0].name).toBe('item');
        expect(predicate.right).toBe('some');

        paths = XPathService.extractFieldPaths("/items/item[@to='me']");
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[1].predicates).toHaveLength(1);
        predicate = paths[0].pathSegments[1].predicates[0];
        expect(predicate.left).toBeInstanceOf(PathExpression);
        expect((predicate.left as PathExpression).pathSegments[0].name).toBe('to');
        expect((predicate.left as PathExpression).pathSegments[0].isAttribute).toBeTruthy();
        expect(predicate.right).toBe('me');

        paths = XPathService.extractFieldPaths("/items/item[@item='some']");
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[1].predicates).toHaveLength(1);
        predicate = paths[0].pathSegments[1].predicates[0];
        expect(predicate.left).toBeInstanceOf(PathExpression);
        expect((predicate.left as PathExpression).pathSegments[0].name).toBe('item');
        expect((predicate.left as PathExpression).pathSegments[0].isAttribute).toBeTruthy();
        expect(predicate.right).toBe('some');
      });

      it('for as an attribute', () => {
        const paths = XPathService.extractFieldPaths('/items/@for');
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('for');
        expect(paths[0].pathSegments[1].isAttribute).toBeTruthy();
      });

      it('multiple', () => {
        const paths = XPathService.extractFieldPaths('$item/items/item/node');
        expect(paths).toHaveLength(1);
        expect(paths[0].documentReferenceName).toBe('item');
        expect(paths[0].pathSegments).toHaveLength(3);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[2].name).toBe('node');
      });
    });

    describe('if-else expressions (issue #2917)', () => {
      it('should extract fields from condition and branches', () => {
        const paths = XPathService.extractFieldPaths(
          'if ($order/status = "VIP") then $order/totalPrice * 0.8 else $order/totalPrice',
        );
        expect(paths).toHaveLength(2);

        // First path: order/status (used in condition)
        expect(paths[0].documentReferenceName).toBe('order');
        expect(paths[0].pathSegments).toHaveLength(1);
        expect(paths[0].pathSegments[0].name).toBe('status');

        // Second path: order/totalPrice (used in both then and else branches)
        expect(paths[1].documentReferenceName).toBe('order');
        expect(paths[1].pathSegments).toHaveLength(1);
        expect(paths[1].pathSegments[0].name).toBe('totalPrice');
      });

      it('should extract fields from nested if-else', () => {
        const paths = XPathService.extractFieldPaths(
          'if ($price > 100) then (if ($vip) then $price * 0.8 else $price * 0.9) else $price',
        );
        expect(paths).toHaveLength(2);

        // price field
        expect(paths[0].documentReferenceName).toBe('price');
        expect(paths[0].pathSegments).toHaveLength(0);

        // vip field
        expect(paths[1].documentReferenceName).toBe('vip');
        expect(paths[1].pathSegments).toHaveLength(0);
      });
    });

    it('should read element and attribute names starting with _ whole', () => {
      const paths = XPathService.extractFieldPaths('/_a/@_b');
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments.map((segment) => [segment.name, segment.isAttribute])).toEqual([
        ['_a', false],
        ['_b', true],
      ]);
    });
  });

  describe('toXPathString()', () => {
    it.each(['/ns0:Root/ns0:opt/@xsi:nil', '/Root/opt/@xsi:nil', '/Root/@ns0:code', '$param/ns0:Root/@ns0:code'])(
      'should round trip namespace-qualified attribute path %s',
      (xpath) => {
        const [path] = XPathService.extractFieldPaths(xpath);
        expect(XPathService.toXPathString(path)).toBe(xpath);
      },
    );

    it('should write an attribute:: axis step with namespace prefix as @prefix:name', () => {
      const [path] = XPathService.extractFieldPaths('/Root/attribute::xsi:nil');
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
      const [contextPath] = XPathService.extractFieldPaths(context);
      const [relativePath] = XPathService.extractFieldPaths(expression, contextPath);

      const absolutePath = XPathService.toAbsolutePath(relativePath);

      expect(absolutePath.pathSegments.map((segment) => segment.name)).toEqual(expected);
    });
  });

  it('getXPathFunctionDefinitions()', () => {
    const functionDefs = XPathService.getXPathFunctionDefinitions();
    expect(Object.keys(functionDefs).length).toBeGreaterThan(9);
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
      const [contextPath] = XPathService.extractFieldPaths(context);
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

  describe('extractVariableNames()', () => {
    const sortedNames = (expression: string, contextPath?: PathExpression) =>
      XPathService.extractVariableNames(expression, contextPath).sort((a, b) => a.localeCompare(b));

    it.each([
      ["concat('$x', $y)", ['y']],
      ['$my-var', ['my-var']],
      ['$my.v', ['my.v']],
      ['$ns:v', ['ns:v']],
      ['/a[$my-var = 1]', ['my-var']],
      ["'$my'", []],
      ['$_foo', ['_foo']],
      ["concat($_foo, 'a')", ['_foo']],
      ['$_foo || $x', ['_foo', 'x']],
      ['$fooé', ['fooé']],
      ["concat($fooé, 'a')", ['fooé']],
      ['/a[$x = 1]', ['x']],
      ['for $i in $x return $i', ['i', 'x']],
      ['some $i in $x satisfies $i', ['i', 'x']],
      ['every $i in $x satisfies $i', ['i', 'x']],
      ['some $a in $x satisfies (for $b in $a return $b)', ['a', 'b', 'x']],
      ['$x || $y', ['x', 'y']],
      ['$x ! $y', ['x', 'y']],
      ['let $y := $x return $y', ['x', 'y']],
      ['$my-var || $z', ['my-var', 'z']],
      ['$ns:v || $y', ['ns:v', 'y']],
      ['$return || $x', ['return', 'x']],
      ['$ || $x', ['x']],
      ['Name', []],
    ])('should read the variable names of %s', (expression, expected) => {
      expect(sortedNames(expression)).toEqual(expected);
    });

    it.each([
      ['', []],
      ['$', []],
      ['$$x', ['x']],
      ["'$x", ['x']],
      ['$ns:', ['ns']],
      [')(', []],
      ['/', []],
      ['$1 || $x', ['x']],
      ['$. || $x', ['x']],
    ])('should not throw for %j', (expression, expected) => {
      expect(sortedNames(expression)).toEqual(expected);
    });

    describe('under a $v/Item context', () => {
      const contextPath = XPathService.extractFieldPaths('$v/Item')[0];

      it.each([
        ['.', ['v']],
        ['string(.)', ['v']],
        ['current()/Name', ['v']],
        ['Name', ['v']],
        ['Name ! upper-case(.)', ['v']],
        ['current()', []],
        ['/', []],
        ['count(/)', []],
        ['/a/b', []],
        ['/a[b = 1]', []],
        ['$a ! $b', ['a', 'b']],
        ['/abs ! $x', ['x']],
        ['$w', ['w']],
        ['$w[. = 1]', ['w']],
        ['$ns:v/a', ['ns:v']],
        ['/.', ['v']],
        ['some $i in Item satisfies $i', ['i']],
      ])('should read the variable names of %s', (expression, expected) => {
        expect(sortedNames(expression, contextPath)).toEqual(expected);
      });
    });

    it('should collect one variable reference starting at every $ token', () => {
      const expressions = [
        ...tokenCoverageExpressions('$x', '$y', '$z'),
        ...NODE_SHAPE_EXPRESSIONS.filter((expression) => /^(for|some|every) /.test(expression)),
        'some $a in $x satisfies (for $b in $a return $b)',
        'for $a in (some $b in $x satisfies $b) return $a',
        'a[for $i in $x return $i]',
        'count(for $i in $x return $i)',
      ];
      const mismatches: string[] = [];
      for (const expression of expressions) {
        const exprNode = XPathService.parse(expression).exprNode;
        const varRefOffsets = (exprNode ? XPathUtil.getAllNodesOfType(exprNode, XPathNodeType.VarRef) : [])
          .map((varRef) => varRef.range.start.offset)
          .sort((a, b) => a - b);
        const dollarOffsets = XPath2Parser.lexer
          .tokenize(expression)
          .tokens.filter((token) => token.tokenType.name === 'Dollar')
          .map((token) => token.startOffset);
        if (varRefOffsets.join() !== dollarOffsets.join()) {
          mismatches.push(`${expression}: $ at [${dollarOffsets.join()}], VarRef at [${varRefOffsets.join()}]`);
        }
      }

      expect(mismatches).toEqual([]);
    });
  });
});
