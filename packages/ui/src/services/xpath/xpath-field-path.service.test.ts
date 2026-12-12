import { PathExpression, PathSegment } from '../../models/datamapper';
import { PredicateOperator } from '../../models/datamapper/xpath';
import { PathExpressionService } from './path-expression.service';
import { XPathFieldPathService } from './xpath-field-path.service';

function contextPath(...names: string[]): PathExpression {
  const path = new PathExpression();
  path.pathSegments = names.map((name) => new PathSegment(name));
  return path;
}

function segmentNames(path: PathExpression): string[] {
  return path.pathSegments.map((segment) => segment.name);
}

function summarize(path: PathExpression) {
  return { isRelative: path.isRelative, documentReferenceName: path.documentReferenceName, names: segmentNames(path) };
}

function extractSinglePath(expression: string, context?: PathExpression): PathExpression {
  const paths = XPathFieldPathService.extractReferencedFieldPaths(expression, context);
  expect(paths).toHaveLength(1);
  return paths[0];
}

describe('XPathFieldPathService', () => {
  describe('extractReferencedFieldPaths()', () => {
    it.each([['/aaa/@id cast as xs:string'], ['-/aaa/@id'], ['/aaa/@id to 7']])(
      'should still extract the path inside %s',
      (expression) => {
        const paths = XPathFieldPathService.extractReferencedFieldPaths(expression);

        expect(segmentNames(paths[0])).toEqual(['aaa', 'id']);
      },
    );

    it.each([
      ['string(-/aaa/@id + /aaa/bbb)'],
      ['/aaa/@id castable as xs:integer and /aaa/bbb'],
      ['/aaa/bbb or /aaa/@id castable as xs:integer'],
    ])('should extract both paths of %s', (expression) => {
      const paths = XPathFieldPathService.extractReferencedFieldPaths(expression);

      expect(paths.map(segmentNames)).toEqual(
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
      const paths = XPathFieldPathService.extractReferencedFieldPaths(expression);

      expect(paths.map(segmentNames)).toEqual(expect.arrayContaining([['aaa'], ['bbb'], ['ccc']]));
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
      const [path] = XPathFieldPathService.extractReferencedFieldPaths(expression);

      expect(path.pathSegments.map(({ name, isAttribute }) => (isAttribute ? `@${name}` : name))).toEqual(expected);
      expect(path.pathSegments.map((segment) => segment.isWildcard)).toEqual(
        expected.map((name) => name.includes('*')),
      );
    });

    it.each([
      {
        description: 'field paths from AST',
        expression: '/aaa/bbb/ccc',
        context: undefined,
        expected: { isRelative: false, documentReferenceName: undefined },
        names: ['aaa', 'bbb', 'ccc'],
      },
      {
        description: 'param field from AST',
        expression: '$param1/aaa/bbb/ccc',
        context: undefined,
        expected: { isRelative: false, documentReferenceName: 'param1' },
        names: ['aaa', 'bbb', 'ccc'],
      },
      {
        description: 'fields from function calls',
        expression: 'upper-case(/aaa/bbb/ddd)',
        context: undefined,
        expected: { isRelative: false, documentReferenceName: undefined },
        names: ['aaa', 'bbb', 'ddd'],
      },
      {
        description: 'field paths with relative parent reference',
        expression: '../Name',
        context: contextPath('Org', 'Person', 'Emails'),
        expected: { isRelative: true },
        names: ['..', 'Name'],
      },
      {
        description: 'field path with ContextItemExpr (.)',
        expression: '.',
        context: contextPath('Org', 'Person', 'Email'),
        expected: { isRelative: false },
        names: ['Org', 'Person', 'Email'],
      },
      {
        description: 'primitive source body',
        expression: '.',
        context: undefined,
        expected: { isRelative: false, documentReferenceName: undefined },
        names: [],
      },
      {
        description: 'field paths from nested parenthesized expression',
        expression: '((/aaa/bbb))',
        context: undefined,
        expected: {},
        names: ['aaa', 'bbb'],
      },
      {
        description: 'field paths from context item in parentheses',
        expression: '(.)',
        context: contextPath('Root', 'Element'),
        expected: {},
        names: ['Root', 'Element'],
      },
      {
        description: 'absolute path without leading slash when relative',
        expression: 'aaa',
        context: undefined,
        expected: { isRelative: true },
        names: ['aaa'],
      },
      {
        description: 'path with current() without context path i.e. from root',
        expression: 'current()/Price',
        context: undefined,
        expected: { isRelative: true },
        names: ['Price'],
      },
      {
        description: 'path with current() without context path i.e. from root',
        expression: 'current()/../Price',
        context: undefined,
        expected: { isRelative: true },
        names: ['..', 'Price'],
      },
      {
        description: 'path with current() with context path',
        expression: 'current()/Price',
        context: contextPath('Root', 'Element'),
        expected: { isRelative: true },
        names: ['Price'],
      },
      {
        description: 'path with current() with context path',
        expression: 'current()/../Price',
        context: contextPath('Root', 'Element'),
        expected: { isRelative: true },
        names: ['..', 'Price'],
      },
      {
        description: 'field paths with reserved keyword to',
        expression: '/note/to',
        context: undefined,
        expected: {},
        names: ['note', 'to'],
      },
      {
        description: 'field paths with reserved keyword item',
        expression: '/items/item/title',
        context: undefined,
        expected: {},
        names: ['items', 'item', 'title'],
      },
      {
        description: 'field paths with reserved keyword to as a variable name',
        expression: '$to/address',
        context: undefined,
        expected: { documentReferenceName: 'to' },
        names: ['address'],
      },
      {
        description: 'field paths with multiple reserved keywords',
        expression: '$item/items/item/node',
        context: undefined,
        expected: { documentReferenceName: 'item' },
        names: ['items', 'item', 'node'],
      },
    ])('should extract $description: $expression', ({ expression, context, expected, names }) => {
      const path = extractSinglePath(expression, context);

      expect(path).toMatchObject(expected);
      expect(segmentNames(path)).toEqual(names);
    });

    it.each([
      {
        description: 'fields from nested function calls',
        expression: 'concatenate(/aaa/bbb/ccc, upper-case(aaa/bbb/ddd), lower-case($param1/eee/fff))',
        expected: [
          { isRelative: false, documentReferenceName: undefined, names: ['aaa', 'bbb', 'ccc'] },
          { isRelative: true, documentReferenceName: undefined, names: ['aaa', 'bbb', 'ddd'] },
          { isRelative: false, documentReferenceName: 'param1', names: ['eee', 'fff'] },
        ],
      },
      {
        description: 'from number formula',
        expression: 'round(100*(PO1/PO1-04 * PO1/PO1-02 * .10 + (PO1/PO1-04 * PO1/PO1-02))) div 100',
        expected: [
          { isRelative: true, documentReferenceName: undefined, names: ['PO1', 'PO1-04'] },
          { isRelative: true, documentReferenceName: undefined, names: ['PO1', 'PO1-02'] },
        ],
      },
    ])('should extract $description: $expression', ({ expression, expected }) => {
      expect(XPathFieldPathService.extractReferencedFieldPaths(expression).map(summarize)).toEqual(expected);
    });

    it('should resolve the explicit attribute axis to the same segment as the @ shorthand', () => {
      const abbreviated = extractSinglePath('/aaa/@id');
      const explicit = extractSinglePath('/aaa/attribute::id');

      expect(explicit.pathSegments).toHaveLength(2);
      const explicitLeaf = explicit.pathSegments[1];
      expect(explicitLeaf.name).toBe('id');
      // Without this the segment describes an element named `id` and field matching looks up
      // the wrong thing, even though isSimplePath accepts the expression.
      expect(explicitLeaf.isAttribute).toBe(true);
      expect(explicitLeaf.isAttribute).toBe(abbreviated.pathSegments[1].isAttribute);
    });

    it.each([
      { expression: '$param1/Item/../Name', documentReferenceName: 'param1' },
      { expression: './Item/../Name', documentReferenceName: undefined },
    ])('should keep the parent reference in $expression', ({ expression, documentReferenceName }) => {
      const path = extractSinglePath(expression);

      expect(path.documentReferenceName).toBe(documentReferenceName);
      expect(segmentNames(path)).toEqual(['Item', '..', 'Name']);
    });

    it('should extract indexed collection', () => {
      const path = extractSinglePath('/ns0:ShipOrder/Item[0]/Title');
      expect(path.isRelative).toBeFalsy();
    });

    it('should extract field paths from current() function in predicate', () => {
      const paths = XPathFieldPathService.extractReferencedFieldPaths('Sub[current()/Sub/Typ="5032"]');
      expect(paths.length).toBeGreaterThan(0);

      const mainPath = paths.find((p) => p.pathSegments.length === 1 && p.pathSegments[0].name === 'Sub');
      expect(mainPath).toBeDefined();
      expect(mainPath?.pathSegments[0].predicates.length).toBe(1);
    });

    it('should extract field paths from empty parenthesized expression', () => {
      const paths = XPathFieldPathService.extractReferencedFieldPaths('()');
      expect(paths).toHaveLength(0);
    });

    it('should extract field paths with predicates containing PathExpression', () => {
      const path = extractSinglePath('/Root/Element[@key=../OtherElement]');
      expect(path.pathSegments).toHaveLength(2);
      expect(path.pathSegments[1].predicates).toHaveLength(1);
    });

    it.each([
      { expression: "/items/item[to='me']", leftName: 'to', isAttribute: false, right: 'me' },
      { expression: "/items/item[item='some']", leftName: 'item', isAttribute: false, right: 'some' },
      { expression: "/items/item[@to='me']", leftName: 'to', isAttribute: true, right: 'me' },
      { expression: "/items/item[@item='some']", leftName: 'item', isAttribute: true, right: 'some' },
    ])(
      'should extract field paths with reserved keyword in predicate: $expression',
      ({ expression, leftName, isAttribute, right }) => {
        const path = extractSinglePath(expression);
        expect(segmentNames(path)).toEqual(['items', 'item']);
        expect(path.pathSegments[1].predicates).toHaveLength(1);
        const predicate = path.pathSegments[1].predicates[0];
        expect(predicate.left).toBeInstanceOf(PathExpression);
        expect((predicate.left as PathExpression).pathSegments[0].name).toBe(leftName);
        expect((predicate.left as PathExpression).pathSegments[0].isAttribute).toBe(isAttribute);
        expect(predicate.right).toBe(right);
      },
    );

    it.each([
      {
        description: 'element and attribute names starting with _ whole',
        expression: '/_a/@_b',
        expected: [
          ['_a', false],
          ['_b', true],
        ],
      },
      {
        description: 'the reserved keyword for as an attribute name',
        expression: '/items/@for',
        expected: [
          ['items', false],
          ['for', true],
        ],
      },
    ])('should read $description: $expression', ({ expression, expected }) => {
      const path = extractSinglePath(expression);
      expect(path.pathSegments.map((segment) => [segment.name, segment.isAttribute])).toEqual(expected);
    });

    describe('if-else expressions (issue #2917)', () => {
      it.each([
        {
          description: 'fields from condition and branches',
          expression: 'if ($order/status = "VIP") then $order/totalPrice * 0.8 else $order/totalPrice',
          expected: [
            // First path: order/status (used in condition)
            { isRelative: false, documentReferenceName: 'order', names: ['status'] },
            // Second path: order/totalPrice (used in both then and else branches)
            { isRelative: false, documentReferenceName: 'order', names: ['totalPrice'] },
          ],
        },
        {
          description: 'fields from nested if-else',
          expression: 'if ($price > 100) then (if ($vip) then $price * 0.8 else $price * 0.9) else $price',
          expected: [
            // price field
            { isRelative: false, documentReferenceName: 'price', names: [] },
            // vip field
            { isRelative: false, documentReferenceName: 'vip', names: [] },
          ],
        },
      ])('should extract $description: $expression', ({ expression, expected }) => {
        expect(XPathFieldPathService.extractReferencedFieldPaths(expression).map(summarize)).toEqual(expected);
      });
    });

    it('should read the root path in /ns0:ShipOrder[@OrderId = /] as an absolute predicate operand with no segments', () => {
      const paths = XPathFieldPathService.extractReferencedFieldPaths('/ns0:ShipOrder[@OrderId = /]');

      const right = paths[0].pathSegments[0].predicates[0].right as PathExpression;
      expect(right.isRelative).toBe(false);
      expect(right.pathSegments).toEqual([]);
    });

    it('should give an empty predicate operand for the arithmetic @Price + 1 in /ns0:ShipOrder/Item[@Qty = @Price + 1]', () => {
      const paths = XPathFieldPathService.extractReferencedFieldPaths('/ns0:ShipOrder/Item[@Qty = @Price + 1]');

      const predicate = paths[0].pathSegments[1].predicates[0];
      expect(predicate.operator).toBe(PredicateOperator.Equal);
      expect(predicate.right).toBe('');
    });
  });

  describe('getLoopContextPath()', () => {
    it.each<[string, PathExpression | undefined, string[] | undefined]>([
      ['reverse(/ns0:ShipOrder/Item)', undefined, ['ShipOrder', 'Item']],
      ['/ns0:ShipOrder/Item', undefined, ['ShipOrder', 'Item']],
      ['Item, Other', contextPath('Root'), ['Root', 'Item']],
      ['current-group()', undefined, undefined],
      ['', undefined, undefined],
      ['   ', undefined, undefined],
    ])('should resolve the loop context path of %j', (expression, context, expected) => {
      const loopPath = XPathFieldPathService.getLoopContextPath(expression, context);

      expect(loopPath && segmentNames(PathExpressionService.toAbsolutePath(loopPath))).toEqual(expected);
    });
  });
});

describe('XPathFieldPathService / JSON', () => {
  describe('extractReferencedFieldPaths()', () => {
    it.each([
      { description: 'JSON representation', expression: "$Account-x/fn:map/fn:string[@key='AccountId']", count: 1 },
      {
        description: 'JSON representation inside function call',
        expression: "upper-case(concat('ORD-', $Account-x/fn:map/fn:string[@key='AccountId'], '-', $OrderSequence))",
        count: 2,
      },
    ])('extract $description', ({ expression, count }) => {
      const paths = XPathFieldPathService.extractReferencedFieldPaths(expression);
      expect(paths).toHaveLength(count);
      expect(paths[0]).toMatchObject({
        isRelative: false,
        pathSegments: [
          { isAttribute: false, prefix: 'fn', name: 'map', predicates: [] },
          {
            isAttribute: false,
            prefix: 'fn',
            name: 'string',
            predicates: [
              {
                left: { pathSegments: [{ isAttribute: true, name: 'key' }] },
                operator: PredicateOperator.Equal,
                right: 'AccountId',
              },
            ],
          },
        ],
      });
    });
  });
});
