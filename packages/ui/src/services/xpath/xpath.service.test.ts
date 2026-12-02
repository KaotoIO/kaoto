import { PathExpression, PathSegment } from '../../models/datamapper';
import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
} from '../../models/datamapper/document';
import { Predicate, PredicateOperator, XPathOutputKind } from '../../models/datamapper/xpath';
import { getCartXsd, getShipOrderXsd } from '../../stubs/datamapper/data-mapper';
import { NODE_SHAPE_EXPRESSIONS, tokenCoverageExpressions } from '../../stubs/datamapper/xpath-expressions';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { XPath2Parser } from './2.0/xpath-2.0-parser';
import { XPathNodeType } from './syntaxtree/xpath-syntaxtree-model';
import { XPathUtil } from './syntaxtree/xpath-syntaxtree-util';
import { XPathService } from './xpath.service';

describe('XPathService', () => {
  describe('isSimplePath()', () => {
    it('should return true for simple element and attribute paths', () => {
      expect(XPathService.isSimplePath('SourceField')).toBe(true);
      expect(XPathService.isSimplePath('/ns0:ShipOrder/ns0:Item/ns0:Note')).toBe(true);
      expect(XPathService.isSimplePath('$Cart/items/item')).toBe(true);
      expect(XPathService.isSimplePath('@id')).toBe(true);
      expect(XPathService.isSimplePath('../parentField')).toBe(true);
      expect(XPathService.isSimplePath('attribute::id')).toBe(true);
    });

    it.each([['-@id'], ['@id cast as xs:string'], ['@id castable as xs:integer'], ['@id to 3']])(
      'should return false for %s, whose atomic operator makes it more than a path',
      (expression) => {
        expect(XPathService.isSimplePath(expression)).toBe(false);
      },
    );

    it('should return true for a path under treat as, which returns its operand unchanged', () => {
      expect(XPathService.isSimplePath('@id treat as attribute()')).toBe(true);
    });

    it.each([['@*'], ['ns0:ShipTo/@*'], ['*'], ['ns0:*'], ['*:Name']])(
      'should return false for %s, whose wildcard selects several nodes',
      (expression) => {
        expect(XPathService.isSimplePath(expression)).toBe(false);
      },
    );

    it('should reject explicit non-child axes', () => {
      expect(XPathService.isSimplePath('ancestor::x')).toBe(false);
      expect(XPathService.isSimplePath('descendant::x')).toBe(false);
    });

    it('should return false for empty or whitespace expressions', () => {
      expect(XPathService.isSimplePath('')).toBe(false);
      expect(XPathService.isSimplePath('   ')).toBe(false);
    });

    it('should return false for expressions with predicates', () => {
      expect(XPathService.isSimplePath('/items/item[@id=1]')).toBe(false);
      expect(XPathService.isSimplePath('$Cart/items[1]')).toBe(false);
    });

    it("should return true for a bare `[@key='literal']` predicate — JSON Schema field addressing", () => {
      // Every fn:map/fn:string/etc. step generated for a JSON field carries this predicate
      // (see JsonSchemaField's constructor) purely to address the map entry by key, not to
      // filter among candidates — so it must not disqualify an otherwise-simple path.
      expect(XPathService.isSimplePath("$Account-x/fn:map/fn:string[@key='Name']")).toBe(true);
      expect(XPathService.isSimplePath("fn:string[@key='Title']")).toBe(true);
      expect(XPathService.isSimplePath("$Account-x/fn:map/fn:map[@key='Address']/fn:string[@key='Street']")).toBe(true);
    });

    it('should return false when the `@key` predicate is not a plain string-literal equality', () => {
      expect(XPathService.isSimplePath('/items/item[@key=1]')).toBe(false);
      expect(XPathService.isSimplePath("/items/item[@notKey='Name']")).toBe(false);
      expect(XPathService.isSimplePath("/items/item[@key!='Name']")).toBe(false);
      expect(XPathService.isSimplePath("/items/item[@key=concat('a','b')]")).toBe(false);
      expect(XPathService.isSimplePath("/items/item[@key='a'][@other='b']")).toBe(false);
    });

    it('should return false for expressions with functions', () => {
      expect(XPathService.isSimplePath('concat(a, b)')).toBe(false);
      expect(XPathService.isSimplePath('upper-case(name)')).toBe(false);
      expect(XPathService.isSimplePath('count(items)')).toBe(false);
    });

    it('should return false for expressions with operators or arithmetic', () => {
      expect(XPathService.isSimplePath('a + b')).toBe(false);
      expect(XPathService.isSimplePath('a and b')).toBe(false);
      expect(XPathService.isSimplePath('a = b')).toBe(false);
      expect(XPathService.isSimplePath("Note != ''")).toBe(false);
    });

    it('should return false for union and intersect expressions', () => {
      expect(XPathService.isSimplePath('/a | /b')).toBe(false);
      expect(XPathService.isSimplePath('a union b')).toBe(false);
      expect(XPathService.isSimplePath('a intersect b')).toBe(false);
      expect(XPathService.isSimplePath('a except b')).toBe(false);
    });

    it('should return true when union and intersect keywords are element names, not operators', () => {
      expect(XPathService.isSimplePath('/union/except')).toBe(true);
      expect(XPathService.isSimplePath('/intersect')).toBe(true);
      expect(XPathService.isSimplePath('/ns0:Root/union')).toBe(true);
    });

    it('should read a step name starting with _ whole', () => {
      expect(XPathService.isSimplePath('/_a')).toBe(true);
    });
  });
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

    it('should classify a for expression returning attributes as ATTRIBUTES', () => {
      expect(XPathService.getOutputKind('for $a in @* return $a', () => XPathOutputKind.ATTRIBUTES)).toBe(
        XPathOutputKind.ATTRIBUTES,
      );
      expect(XPathService.getOutputKind('for $a in /ns0:ShipOrder/@* return $a')).toBe(XPathOutputKind.ATTRIBUTES);
      expect(XPathService.getOutputKind('for $a in /ns0:ShipOrder return $a/@*')).toBe(XPathOutputKind.ATTRIBUTES);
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

  describe('parse()', () => {
    it('should parse a field path', () => {
      const result = XPathService.parse('/aaa/bbb/ccc');
      expect(result.cst).toBeDefined();
      expect(result.exprNode).toBeDefined();
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
    });

    it('should parse a field which contains a reserved word in its spelling', () => {
      let result = XPathService.parse('/shiporder/orderperson');
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.cst).toBeDefined();
      expect(result.exprNode).toBeDefined();

      result = XPathService.parse('/shiporder/orderperson/');
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.cst).toBeDefined();
      expect(result.exprNode).toBeDefined();

      result = XPathService.parse('/from/me/to/you');
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.cst).toBeDefined();
      expect(result.exprNode).toBeDefined();
    });

    it('should parse xpath with string literal', () => {
      const result = XPathService.parse("'Hello', /shiporder/orderperson, '!'");
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.cst).toBeDefined();
      expect(result.exprNode).toBeDefined();
    });

    it('should parse numeric literal', () => {
      let result = XPathService.parse('128');
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.exprNode).toBeDefined();
      let literals = XPathUtil.getAllNodesOfType(result.exprNode!, XPathNodeType.Literal);
      expect(literals).toHaveLength(1);
      expect(literals[0].value).toBe(128);
      expect(literals[0].literalType).toBe('integer');

      result = XPathService.parse('0.1');
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.exprNode).toBeDefined();
      literals = XPathUtil.getAllNodesOfType(result.exprNode!, XPathNodeType.Literal);
      expect(literals).toHaveLength(1);
      expect(literals[0].value).toEqual(0.1);
      expect(literals[0].literalType).toBe('decimal');

      result = XPathService.parse('4268.22752E11');
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.exprNode).toBeDefined();
      literals = XPathUtil.getAllNodesOfType(result.exprNode!, XPathNodeType.Literal);
      expect(literals).toHaveLength(1);
      expect(literals[0].value).toBe(4268.22752e11);
      expect(literals[0].literalType).toBe('double');
    });

    it('should parse xpath with relative parent reference inside for-each', () => {
      const result = XPathService.parse('../Name');
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.cst).toBeDefined();
      expect(result.exprNode).toBeDefined();

      const result2 = XPathService.parse('../../Name');
      expect(result2.lexErrors).toHaveLength(0);
      expect(result2.parseErrors).toHaveLength(0);
      expect(result2.cst).toBeDefined();
      expect(result2.exprNode).toBeDefined();
    });

    describe('should parse with reserved word', () => {
      describe('in the path', () => {
        it('to in the middle of the path', () => {
          let result = XPathService.parse('/from/to/you');
          expect(result.lexErrors).toHaveLength(0);
          expect(result.parseErrors).toHaveLength(0);
          expect(result.cst).toBeDefined();
          expect(result.exprNode).toBeDefined();

          result = XPathService.parse('/to/from');
          expect(result.lexErrors).toHaveLength(0);
          expect(result.parseErrors).toHaveLength(0);
          expect(result.cst).toBeDefined();
          expect(result.exprNode).toBeDefined();
        });

        it('to as the last field', () => {
          const result = XPathService.parse('/note/to');
          expect(result.lexErrors).toHaveLength(0);
          expect(result.parseErrors).toHaveLength(0);
          expect(result.cst).toBeDefined();
          expect(result.exprNode).toBeDefined();
        });

        it('item in the middle of the path', () => {
          let result = XPathService.parse('/items/item/title');
          expect(result.lexErrors).toHaveLength(0);
          expect(result.parseErrors).toHaveLength(0);
          expect(result.cst).toBeDefined();
          expect(result.exprNode).toBeDefined();

          result = XPathService.parse('/item/title');
          expect(result.lexErrors).toHaveLength(0);
          expect(result.parseErrors).toHaveLength(0);
          expect(result.cst).toBeDefined();
          expect(result.exprNode).toBeDefined();
        });

        it('item as the last field', () => {
          const result = XPathService.parse('/items/item');
          expect(result.lexErrors).toHaveLength(0);
          expect(result.parseErrors).toHaveLength(0);
          expect(result.cst).toBeDefined();
          expect(result.exprNode).toBeDefined();
        });
      });

      describe('as a param name', () => {
        it('to', () => {
          const result = XPathService.parse('$to/me/from/you');
          expect(result.lexErrors).toHaveLength(0);
          expect(result.parseErrors).toHaveLength(0);
          expect(result.cst).toBeDefined();
          expect(result.exprNode).toBeDefined();
        });

        it('item', () => {
          const result = XPathService.parse('$item/title');
          expect(result.lexErrors).toHaveLength(0);
          expect(result.parseErrors).toHaveLength(0);
          expect(result.cst).toBeDefined();
          expect(result.exprNode).toBeDefined();
        });
      });

      it('in the predicate', () => {
        let result = XPathService.parse("/items[for='me']");
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();

        result = XPathService.parse("/items[@for='me']");
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();

        result = XPathService.parse("/items[item='me']");
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();

        result = XPathService.parse("/items[@item='me']");
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();
      });

      it('as an attribute name', () => {
        let result = XPathService.parse('/items/@for');
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();

        result = XPathService.parse('/items/@item');
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();

        result = XPathService.parse('$item/@node');
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();

        result = XPathService.parse('$node/@for');
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();
      });

      it.each([
        ['item', '$item/items/item/title'],
        ['for', '$for/items/for'],
        ['node', '$node/elements/node'],
      ])('%s in both param and path', (_keyword, expression) => {
        const result = XPathService.parse(expression);
        expect(result.lexErrors).toHaveLength(0);
        expect(result.parseErrors).toHaveLength(0);
        expect(result.cst).toBeDefined();
        expect(result.exprNode).toBeDefined();
      });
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

  describe('extractReferencedFieldPaths()', () => {
    it.each([['/aaa/@id cast as xs:string'], ['-/aaa/@id'], ['/aaa/@id to 7']])(
      'should still extract the path inside %s',
      (expression) => {
        const paths = XPathService.extractReferencedFieldPaths(expression);

        expect(paths[0].pathSegments.map((segment) => segment.name)).toEqual(['aaa', 'id']);
      },
    );

    it.each([
      ['string(-/aaa/@id + /aaa/bbb)'],
      ['/aaa/@id castable as xs:integer and /aaa/bbb'],
      ['/aaa/bbb or /aaa/@id castable as xs:integer'],
    ])('should extract both paths of %s', (expression) => {
      const paths = XPathService.extractReferencedFieldPaths(expression);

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
      const paths = XPathService.extractReferencedFieldPaths(expression);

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
      const [path] = XPathService.extractReferencedFieldPaths(expression);

      expect(path.pathSegments.map(({ name, isAttribute }) => (isAttribute ? `@${name}` : name))).toEqual(expected);
      expect(path.pathSegments.map((segment) => segment.isWildcard)).toEqual(
        expected.map((name) => name.includes('*')),
      );
    });

    it('should extract field paths from AST', () => {
      const paths = XPathService.extractReferencedFieldPaths('/aaa/bbb/ccc');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBeUndefined();
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
      expect(paths[0].pathSegments[2].name).toBe('ccc');
    });

    it('should resolve the explicit attribute axis to the same segment as the @ shorthand', () => {
      const abbreviated = XPathService.extractReferencedFieldPaths('/aaa/@id');
      const explicit = XPathService.extractReferencedFieldPaths('/aaa/attribute::id');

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
      const paths = XPathService.extractReferencedFieldPaths('$param1/aaa/bbb/ccc');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBe('param1');
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
      expect(paths[0].pathSegments[2].name).toBe('ccc');
    });

    it('should extract fields from function calls', () => {
      const paths = XPathService.extractReferencedFieldPaths('upper-case(/aaa/bbb/ddd)');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBeUndefined();
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
      expect(paths[0].pathSegments[2].name).toBe('ddd');
    });

    it('should extract fields from nested function calls', () => {
      const paths = XPathService.extractReferencedFieldPaths(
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

      const paths = XPathService.extractReferencedFieldPaths('../Name', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[1].name).toBe('Name');
    });

    it.each([
      { expression: '$param1/Item/../Name', documentReferenceName: 'param1' },
      { expression: './Item/../Name', documentReferenceName: undefined },
    ])('should keep the parent reference in $expression', ({ expression, documentReferenceName }) => {
      const paths = XPathService.extractReferencedFieldPaths(expression);

      expect(paths).toHaveLength(1);
      expect(paths[0].documentReferenceName).toBe(documentReferenceName);
      expect(paths[0].pathSegments.map((segment) => segment.name)).toEqual(['Item', '..', 'Name']);
    });

    it('should extract field path with ContextItemExpr (.)', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments = [new PathSegment('Org', false), new PathSegment('Person'), new PathSegment('Email')];

      const paths = XPathService.extractReferencedFieldPaths('.', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].pathSegments).toHaveLength(3);
      expect(paths[0].pathSegments[2].name).toBe('Email');
    });

    it('should extract primitive source body', () => {
      const paths = XPathService.extractReferencedFieldPaths('.');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
      expect(paths[0].documentReferenceName).toBeUndefined();
      expect(paths[0].pathSegments).toHaveLength(0);
    });

    it('should extract from number formula', () => {
      const paths = XPathService.extractReferencedFieldPaths(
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
      const paths = XPathService.extractReferencedFieldPaths('/ns0:ShipOrder/Item[0]/Title');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeFalsy();
    });

    it('should extract field paths from current() function in predicate', () => {
      const paths = XPathService.extractReferencedFieldPaths('Sub[current()/Sub/Typ="5032"]');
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
      const paths = XPathService.extractReferencedFieldPaths('()');
      expect(paths).toHaveLength(0);
    });

    it('should extract field paths from nested parenthesized expression', () => {
      const paths = XPathService.extractReferencedFieldPaths('((/aaa/bbb))');
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
      expect(paths[0].pathSegments[1].name).toBe('bbb');
    });

    it('should extract field paths from context item in parentheses', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments = [new PathSegment('Root'), new PathSegment('Element')];
      const paths = XPathService.extractReferencedFieldPaths('(.)', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[0].name).toBe('Root');
      expect(paths[0].pathSegments[1].name).toBe('Element');
    });

    it('should extract field paths with predicates containing PathExpression', () => {
      const paths = XPathService.extractReferencedFieldPaths('/Root/Element[@key=../OtherElement]');
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[1].predicates).toHaveLength(1);
    });

    it('should extract absolute path without leading slash when relative', () => {
      const paths = XPathService.extractReferencedFieldPaths('aaa');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(1);
      expect(paths[0].pathSegments[0].name).toBe('aaa');
    });

    it('should extract path with current() without context path i.e. from root', () => {
      let paths = XPathService.extractReferencedFieldPaths('current()/Price');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(1);
      expect(paths[0].pathSegments[0].name).toBe('Price');

      paths = XPathService.extractReferencedFieldPaths('current()/../Price');
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[1].name).toBe('Price');
    });

    it('should extract path with current() with context path', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments = [new PathSegment('Root'), new PathSegment('Element')];
      let paths = XPathService.extractReferencedFieldPaths('current()/Price', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(1);
      expect(paths[0].pathSegments[0].name).toBe('Price');

      paths = XPathService.extractReferencedFieldPaths('current()/../Price', contextPath);
      expect(paths).toHaveLength(1);
      expect(paths[0].isRelative).toBeTruthy();
      expect(paths[0].pathSegments).toHaveLength(2);
      expect(paths[0].pathSegments[1].name).toBe('Price');
    });

    describe('should extract field paths with reserved keyword', () => {
      it('to', () => {
        const paths = XPathService.extractReferencedFieldPaths('/note/to');
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('note');
        expect(paths[0].pathSegments[1].name).toBe('to');
      });

      it('item', () => {
        const paths = XPathService.extractReferencedFieldPaths('/items/item/title');
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(3);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[2].name).toBe('title');
      });

      it('to as a variable name', () => {
        const paths = XPathService.extractReferencedFieldPaths('$to/address');
        expect(paths).toHaveLength(1);
        expect(paths[0].documentReferenceName).toBe('to');
        expect(paths[0].pathSegments).toHaveLength(1);
        expect(paths[0].pathSegments[0].name).toBe('address');
      });

      it('in predicate', () => {
        let paths = XPathService.extractReferencedFieldPaths("/items/item[to='me']");
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[1].predicates).toHaveLength(1);
        let predicate = paths[0].pathSegments[1].predicates[0];
        expect(predicate.left).toBeInstanceOf(PathExpression);
        expect((predicate.left as PathExpression).pathSegments[0].name).toBe('to');
        expect(predicate.right).toBe('me');

        paths = XPathService.extractReferencedFieldPaths("/items/item[item='some']");
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('item');
        expect(paths[0].pathSegments[1].predicates).toHaveLength(1);
        predicate = paths[0].pathSegments[1].predicates[0];
        expect(predicate.left).toBeInstanceOf(PathExpression);
        expect((predicate.left as PathExpression).pathSegments[0].name).toBe('item');
        expect(predicate.right).toBe('some');

        paths = XPathService.extractReferencedFieldPaths("/items/item[@to='me']");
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

        paths = XPathService.extractReferencedFieldPaths("/items/item[@item='some']");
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
        const paths = XPathService.extractReferencedFieldPaths('/items/@for');
        expect(paths).toHaveLength(1);
        expect(paths[0].pathSegments).toHaveLength(2);
        expect(paths[0].pathSegments[0].name).toBe('items');
        expect(paths[0].pathSegments[1].name).toBe('for');
        expect(paths[0].pathSegments[1].isAttribute).toBeTruthy();
      });

      it('multiple', () => {
        const paths = XPathService.extractReferencedFieldPaths('$item/items/item/node');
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
        const paths = XPathService.extractReferencedFieldPaths(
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
        const paths = XPathService.extractReferencedFieldPaths(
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
      const paths = XPathService.extractReferencedFieldPaths('/_a/@_b');
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments.map((segment) => [segment.name, segment.isAttribute])).toEqual([
        ['_a', false],
        ['_b', true],
      ]);
    });

    describe('for-return expressions (issue #4561)', () => {
      it('should extract both the binding path and the resolved return path', () => {
        const paths = XPathService.extractReferencedFieldPaths('for $i in /ns0:ShipOrder/Item return $i/Title');
        expect(paths).toHaveLength(2);
        expect(paths[0].pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item']);
        expect(paths[1].pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item', 'Title']);
      });

      it('should resolve relative bindings within contextPath', () => {
        const contextPath = new PathExpression();
        contextPath.pathSegments = [new PathSegment('ShipOrder', false)];
        const paths = XPathService.extractReferencedFieldPaths('for $i in Item return $i/Title', contextPath);
        expect(paths).toHaveLength(2);
        expect(paths[0].isRelative).toBe(true);
        expect(paths[0].pathSegments.map((s) => s.name)).toEqual(['Item']);
        expect(paths[1].isRelative).toBe(true);
        expect(paths[1].pathSegments.map((s) => s.name)).toEqual(['Item', 'Title']);
      });

      it('should resolve chained bindings', () => {
        const paths = XPathService.extractReferencedFieldPaths(
          'for $i in /ns0:ShipOrder/Item, $t in $i/Title return $t/Name',
        );
        expect(paths).toHaveLength(3);
        expect(paths[0].pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item']);
        expect(paths[1].pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item', 'Title']);
        expect(paths[2].pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item', 'Title', 'Name']);
      });

      it('should handle non-path bindings gracefully without adding spurious paths or throwing', () => {
        const paths = XPathService.extractReferencedFieldPaths('for $i in 1 to 3 return $i/Title');
        expect(paths).toHaveLength(0);
      });

      it('should handle self-referencing and shadowed bindings safely', () => {
        const selfRef = XPathService.extractReferencedFieldPaths('for $i in $i/Item return $i/Title');
        expect(selfRef).toBeDefined();

        const shadowed = XPathService.extractReferencedFieldPaths('for $i in /A return for $i in /B return $i/C');
        expect(shadowed).toHaveLength(3);
        expect(shadowed[0].pathSegments.map((s) => s.name)).toEqual(['A']);
        expect(shadowed[1].pathSegments.map((s) => s.name)).toEqual(['B']);
        expect(shadowed[2].pathSegments.map((s) => s.name)).toEqual(['B', 'C']);
      });
    });
  });

  describe('toXPathString()', () => {
    it('should generate XPath with document reference', () => {
      const pe = new PathExpression();
      pe.documentReferenceName = 'Account-x';
      const xpath = XPathService.toXPathString(pe);
      expect(xpath).toBe('$Account-x');
    });

    it('should generate XPath with predicates', () => {
      const pe = new PathExpression();
      const key = new PathExpression(undefined, true);
      key.pathSegments = [new PathSegment('key', true)];
      pe.pathSegments.push(
        new PathSegment('Element', false, '', [new Predicate(key, PredicateOperator.Equal, 'value')]),
      );
      const xpath = XPathService.toXPathString(pe);
      expect(xpath).toBe("/Element[@key='value']");
    });

    it('should generate XPath with namespace prefix', () => {
      const pe = new PathExpression();
      pe.pathSegments.push(new PathSegment('Element', false, 'ns0'));
      const xpath = XPathService.toXPathString(pe);
      expect(xpath).toBe('/ns0:Element');
    });

    it('should generate XPath with attribute', () => {
      const pe = new PathExpression();
      pe.pathSegments.push(new PathSegment('attr', true, 'ns0'));
      const xpath = XPathService.toXPathString(pe);
      expect(xpath).toBe('/@ns0:attr');
    });

    it('should generate XPath with attribute without namespace prefix', () => {
      const pe = new PathExpression();
      pe.pathSegments.push(new PathSegment('Root', false, 'ns0'));
      pe.pathSegments.push(new PathSegment('attr', true));
      expect(XPathService.toXPathString(pe)).toBe('/ns0:Root/@attr');
    });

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

    it('should generate context item expression for empty relative path', () => {
      const emptyRelativePath = new PathExpression();
      emptyRelativePath.isRelative = true;
      emptyRelativePath.pathSegments = [];

      const xpathString = XPathService.toXPathString(emptyRelativePath);
      expect(xpathString).toBe('.');
    });

    it('should generate XPath with multiple predicates using and', () => {
      const pe = new PathExpression();

      const key1 = new PathExpression(undefined, true);
      key1.pathSegments = [new PathSegment('key1', true)];
      const key2 = new PathExpression(undefined, true);
      key2.pathSegments.push(new PathSegment('key2', true));

      pe.pathSegments.push(
        new PathSegment('Element', false, '', [
          new Predicate(key1, PredicateOperator.Equal, 'value1'),
          new Predicate(key2, PredicateOperator.Equal, 'value2'),
        ]),
      );
      const xpath = XPathService.toXPathString(pe);
      expect(xpath).toBe("/Element[@key1='value1' and @key2='value2']");
    });

    it('should generate XPath with PathExpression in predicate', () => {
      const predicatePath = new PathExpression(undefined, true);
      predicatePath.pathSegments.push(new PathSegment('OtherElement'));

      const pe = new PathExpression();
      pe.pathSegments.push(
        new PathSegment('Element', false, '', [new Predicate(predicatePath, PredicateOperator.Equal, 'value')]),
      );
      const xpath = XPathService.toXPathString(pe);
      expect(xpath).toBe("/Element[OtherElement='value']");
    });

    it('should generate relative XPath with document reference and slash separator', () => {
      const pe = new PathExpression();
      pe.isRelative = true;
      pe.documentReferenceName = 'param1';
      pe.pathSegments.push(new PathSegment('Element'));
      let xpath = XPathService.toXPathString(pe);
      expect(xpath).toBe('Element');

      pe.isRelative = false;
      xpath = XPathService.toXPathString(pe);
      expect(xpath).toBe('$param1/Element');
    });
  });

  describe('toAbsolutePath()', () => {
    it('should return same path if already absolute', () => {
      const absolutePath = new PathExpression();
      absolutePath.pathSegments.push(new PathSegment('Root'), new PathSegment('Element'));

      const result = XPathService.toAbsolutePath(absolutePath);
      expect(result).toBe(absolutePath);
      expect(result.pathSegments).toHaveLength(2);
    });

    it('should normalize the parent references of an absolute path', () => {
      const absolutePath = new PathExpression();
      absolutePath.documentReferenceName = 'param1';
      absolutePath.pathSegments.push(new PathSegment('Root'), new PathSegment('Item'), new PathSegment('..'));

      const result = XPathService.toAbsolutePath(absolutePath);

      expect(result).not.toBe(absolutePath);
      expect(result.isRelative).toBe(false);
      expect(result.documentReferenceName).toBe('param1');
      expect(result.pathSegments.map((segment) => segment.name)).toEqual(['Root']);
    });

    it('should resolve a relative path without a context path from the document root', () => {
      const relativePath = new PathExpression(undefined, true);
      relativePath.pathSegments.push(new PathSegment('Root'), new PathSegment('..'), new PathSegment('Other'));

      const absolutePath = XPathService.toAbsolutePath(relativePath);

      expect(absolutePath).not.toBe(relativePath);
      expect(absolutePath.isRelative).toBe(false);
      expect(absolutePath.pathSegments.map((segment) => segment.name)).toEqual(['Other']);
    });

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

    it('should convert relative path with parent references', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments.push(new PathSegment('Root'), new PathSegment('Parent'), new PathSegment('Current'));

      const relativePath = new PathExpression(contextPath);
      relativePath.pathSegments.push(new PathSegment('..'), new PathSegment('Sibling'));

      const absolutePath = XPathService.toAbsolutePath(relativePath);
      expect(absolutePath.pathSegments).toHaveLength(3);
      expect(absolutePath.pathSegments[0].name).toBe('Root');
      expect(absolutePath.pathSegments[1].name).toBe('Parent');
      expect(absolutePath.pathSegments[2].name).toBe('Sibling');
    });

    it('should handle multiple parent references', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments.push(new PathSegment('A'), new PathSegment('B'), new PathSegment('C'));

      const relativePath = new PathExpression(contextPath);
      relativePath.pathSegments.push(new PathSegment('..'), new PathSegment('..'), new PathSegment('D'));

      const absolutePath = XPathService.toAbsolutePath(relativePath);
      expect(absolutePath.pathSegments).toHaveLength(2);
      expect(absolutePath.pathSegments[0].name).toBe('A');
      expect(absolutePath.pathSegments[1].name).toBe('D');
    });

    it('should propagate documentReferenceName from nested context paths', () => {
      const rootContext = new PathExpression();
      rootContext.documentReferenceName = 'param1';
      rootContext.pathSegments.push(new PathSegment('Root'));

      const nestedContext = new PathExpression(rootContext);
      nestedContext.pathSegments.push(new PathSegment('Nested'));

      const relativePath = new PathExpression(nestedContext);
      relativePath.pathSegments.push(new PathSegment('Field'));

      const absolutePath = XPathService.toAbsolutePath(relativePath);
      expect(absolutePath.documentReferenceName).toBe('param1');
      expect(absolutePath.pathSegments).toHaveLength(3);
      expect(absolutePath.pathSegments[0].name).toBe('Root');
      expect(absolutePath.pathSegments[1].name).toBe('Nested');
      expect(absolutePath.pathSegments[2].name).toBe('Field');
    });
  });

  describe('addSource()', () => {
    it('should add source to empty expression', () => {
      const source = new PathExpression();
      source.pathSegments.push(new PathSegment('Field'));

      const result = XPathService.addSource('', source);
      expect(result).toBe('/Field');
    });

    it('should add source to existing expression with comma', () => {
      const source = new PathExpression();
      source.pathSegments.push(new PathSegment('Field2'));

      const result = XPathService.addSource('/Field1', source);
      expect(result).toBe('/Field1, /Field2');
    });
  });

  it('getXPathFunctionDefinitions()', () => {
    const functionDefs = XPathService.getXPathFunctionDefinitions();
    expect(Object.keys(functionDefs).length).toBeGreaterThan(9);
  });

  describe('toPathExpression()', () => {
    let bodyDoc: IDocument;
    let cart2Doc: IDocument;

    beforeEach(() => {
      const bodyDefinition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'shipOrder.xsd': getShipOrderXsd() },
      );
      bodyDoc = XmlSchemaDocumentService.createXmlSchemaDocument(bodyDefinition).document!;
      const cart2Definition = new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.XML_SCHEMA, 'Cart2', {
        'cart.xsd': getCartXsd(),
      });
      cart2Doc = XmlSchemaDocumentService.createXmlSchemaDocument(cart2Definition).document!;
    });

    it('should generate relative path when source and context are from same document', () => {
      const contextPath = new PathExpression();
      contextPath.isRelative = false;
      contextPath.pathSegments = [new PathSegment('ShipOrder', false), new PathSegment('Item', false)];

      const shipOrderField = bodyDoc.fields.find((f) => f.name === 'ShipOrder')!;
      const itemField = shipOrderField.fields.find((f) => f.name === 'Item')!;
      const titleField = itemField.fields.find((f) => f.name === 'Title')!;

      const result = XPathService.toPathExpression({}, titleField, contextPath);

      expect(result.isRelative).toBe(true);
      expect(result.documentReferenceName).toBeUndefined();
      expect(result.pathSegments).toHaveLength(1);
      expect(result.pathSegments[0].name).toBe('Title');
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

    it('should generate absolute path when source and context are from different documents', () => {
      const contextPath = new PathExpression();
      contextPath.isRelative = false;
      contextPath.documentReferenceName = undefined;
      contextPath.pathSegments = [new PathSegment('ShipOrder', false), new PathSegment('Item', false)];

      const cartField = cart2Doc.fields.find((f) => f.name === 'Cart')!;
      const itemField = cartField.fields.find((f) => f.name === 'Item')!;
      const noteField = itemField.fields.find((f) => f.name === 'Note')!;

      const result = XPathService.toPathExpression({}, noteField, contextPath);

      expect(result.isRelative).toBeFalsy();
      expect(result.documentReferenceName).toBe('Cart2');
      expect(result.pathSegments).toHaveLength(3);
      expect(result.pathSegments[0].name).toBe('Cart');
      expect(result.pathSegments[1].name).toBe('Item');
      expect(result.pathSegments[2].name).toBe('Note');
    });

    it('should generate absolute path when context is from param and source is from body', () => {
      const contextPath = new PathExpression();
      contextPath.isRelative = false;
      contextPath.documentReferenceName = 'Cart1';
      contextPath.pathSegments = [new PathSegment('Cart', false), new PathSegment('Item', false)];

      const shipOrderField = bodyDoc.fields.find((f) => f.name === 'ShipOrder')!;
      const orderPersonField = shipOrderField.fields.find((f) => f.name === 'OrderPerson')!;

      const result = XPathService.toPathExpression({}, orderPersonField, contextPath);

      expect(result.isRelative).toBeFalsy();
      expect(result.documentReferenceName).toBeUndefined();
      expect(result.pathSegments).toHaveLength(2);
      expect(result.pathSegments[0].name).toBe('ShipOrder');
      expect(result.pathSegments[1].name).toBe('OrderPerson');
    });

    it('should exclude choice wrapper fields from generated XPath', () => {
      const xsdContent = `<?xml version="1.0" encoding="UTF-8"?>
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
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'root.xsd': xsdContent },
      );
      const doc = XmlSchemaDocumentService.createXmlSchemaDocument(definition).document!;
      const rootField = doc.fields.find((f) => f.name === 'Root')!;
      const choiceWrapper = rootField.fields.find((f) => f.wrapperKind === 'choice')!;
      const optionA = choiceWrapper.fields.find((f) => f.name === 'OptionA')!;

      const result = XPathService.toPathExpression({}, optionA);

      expect(result.pathSegments.every((s) => s.name !== '__choice__')).toBe(true);
      expect(result.pathSegments).toHaveLength(2);
      expect(result.pathSegments[0].name).toBe('Root');
      expect(result.pathSegments[1].name).toBe('OptionA');
    });

    it('should exclude choice wrapper fields from relative XPath when context path is provided', () => {
      const xsdContent = `<?xml version="1.0" encoding="UTF-8"?>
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
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'root.xsd': xsdContent },
      );
      const doc = XmlSchemaDocumentService.createXmlSchemaDocument(definition).document!;
      const rootField = doc.fields.find((f) => f.name === 'Root')!;
      const choiceWrapper = rootField.fields.find((f) => f.wrapperKind === 'choice')!;
      const optionA = choiceWrapper.fields.find((f) => f.name === 'OptionA')!;

      const contextPath = new PathExpression();
      contextPath.isRelative = false;
      contextPath.pathSegments = [new PathSegment('Root', false)];

      const result = XPathService.toPathExpression({}, optionA, contextPath);

      expect(result.pathSegments.every((s) => s.name !== '__choice__')).toBe(true);
      expect(result.isRelative).toBe(true);
      expect(result.pathSegments).toHaveLength(1);
      expect(result.pathSegments[0].name).toBe('OptionA');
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
      ['for $i in $x return $i', ['x']],
      ['for $i in $param/Item return $i/Title', ['param']],
      ['$i, (for $i in /A return $i)', ['i']],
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
      const contextPath = XPathService.extractReferencedFieldPaths('$v/Item')[0];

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

  describe('getLoopContextPath()', () => {
    it('should return return-path for a top-level for expression', () => {
      const path = XPathService.getLoopContextPath('for $i in /ns0:ShipOrder/Item return $i/Title');
      expect(path).toBeDefined();
      expect(path?.pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item', 'Title']);
    });

    it('should return relative return-path for a relative for expression with contextPath', () => {
      const contextPath = new PathExpression();
      contextPath.pathSegments = [new PathSegment('ShipOrder', false)];
      const path = XPathService.getLoopContextPath('for $i in Item return $i/Title', contextPath);
      expect(path).toBeDefined();
      expect(path?.isRelative).toBe(true);
      expect(path?.pathSegments.map((s) => s.name)).toEqual(['Item', 'Title']);
    });

    it('should return undefined for non-path for return expression', () => {
      expect(XPathService.getLoopContextPath('for $i in 1 to 3 return $i/Title')).toBeUndefined();
      expect(XPathService.getLoopContextPath('for $i in /a return 123')).toBeUndefined();
    });

    it('should return undefined for distinct-values(for ...)', () => {
      expect(
        XPathService.getLoopContextPath('distinct-values(for $i in /ns0:ShipOrder/Item return $i/Title)'),
      ).toBeUndefined();
    });

    it('should extract path for reverse() or standard path', () => {
      const reversePath = XPathService.getLoopContextPath('reverse(/ns0:ShipOrder/Item)');
      expect(reversePath).toBeDefined();
      expect(reversePath?.pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item']);

      const plainPath = XPathService.getLoopContextPath('/ns0:ShipOrder/Item');
      expect(plainPath).toBeDefined();
      expect(plainPath?.pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item']);
    });

    it('should return undefined for current-group() or empty expressions', () => {
      expect(XPathService.getLoopContextPath('current-group()')).toBeUndefined();
      expect(XPathService.getLoopContextPath('')).toBeUndefined();
    });
  });

  describe('extractOutputFieldPaths()', () => {
    it('should return the return paths of a for expression', () => {
      const paths = XPathService.extractOutputFieldPaths('for $i in /ns0:ShipOrder/Item return $i/Title');
      expect(paths).toHaveLength(1);
      expect(paths[0].pathSegments.map((s) => s.name)).toEqual(['ShipOrder', 'Item', 'Title']);
    });

    it('should return paths from union and if branches', () => {
      const unionPaths = XPathService.extractOutputFieldPaths('/A/B | /C/D');
      expect(unionPaths).toHaveLength(2);
      expect(unionPaths[0].pathSegments.map((s) => s.name)).toEqual(['A', 'B']);
      expect(unionPaths[1].pathSegments.map((s) => s.name)).toEqual(['C', 'D']);

      const ifPaths = XPathService.extractOutputFieldPaths('if ($x) then /A/B else /C/D');
      expect(ifPaths).toHaveLength(2);
      expect(ifPaths[0].pathSegments.map((s) => s.name)).toEqual(['A', 'B']);
      expect(ifPaths[1].pathSegments.map((s) => s.name)).toEqual(['C', 'D']);
    });

    it('should return empty array for atomic or invalid expressions', () => {
      expect(XPathService.extractOutputFieldPaths('1 + 2')).toEqual([]);
      expect(XPathService.extractOutputFieldPaths('')).toEqual([]);
      expect(XPathService.extractOutputFieldPaths('distinct-values(/A/B)')).toEqual([]);
    });
  });
});
