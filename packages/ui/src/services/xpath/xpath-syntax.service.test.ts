import { PathExprNode, XPathNodeType } from './syntaxtree/xpath-syntaxtree-model';
import { XPathUtil } from './syntaxtree/xpath-syntaxtree-util';
import { XPathParserResult } from './xpath-model';
import { XPathSyntaxService } from './xpath-syntax.service';

function getFirstStep(expression: string) {
  const parsed = XPathSyntaxService.parse(expression);
  const pathNode = parsed.exprNode?.expressions[0] as PathExprNode;
  return pathNode.steps[0];
}

function parseWithoutErrors(expression: string): XPathParserResult {
  const result = XPathSyntaxService.parse(expression);
  expect(result.lexErrors).toHaveLength(0);
  expect(result.parseErrors).toHaveLength(0);
  expect(result.cst).toBeDefined();
  expect(result.exprNode).toBeDefined();
  return result;
}

describe('XPathSyntaxService', () => {
  describe('parse()', () => {
    it.each([
      ['a field path', '/aaa/bbb/ccc'],
      ['a field which contains a reserved word in its spelling', '/shiporder/orderperson'],
      ['a field which contains a reserved word in its spelling', '/shiporder/orderperson/'],
      ['a field which contains a reserved word in its spelling', '/from/me/to/you'],
      ['xpath with string literal', "'Hello', /shiporder/orderperson, '!'"],
      ['xpath with relative parent reference inside for-each', '../Name'],
      ['xpath with relative parent reference inside for-each', '../../Name'],
    ])('should parse %s: %s', (_description, expression) => {
      parseWithoutErrors(expression);
    });

    it.each([
      ['128', 128, 'integer'],
      ['0.1', 0.1, 'decimal'],
      ['4268.22752E11', 4268.22752e11, 'double'],
    ])('should parse numeric literal %s', (expression, value, literalType) => {
      const result = parseWithoutErrors(expression);
      const literals = XPathUtil.getAllNodesOfType(result.exprNode!, XPathNodeType.Literal);
      expect(literals).toHaveLength(1);
      expect(literals[0].value).toBe(value);
      expect(literals[0].literalType).toBe(literalType);
    });

    describe('should parse with reserved word', () => {
      it.each([
        ['to in the middle of the path', '/from/to/you'],
        ['to in the middle of the path', '/to/from'],
        ['to as the last field', '/note/to'],
        ['item in the middle of the path', '/items/item/title'],
        ['item in the middle of the path', '/item/title'],
        ['item as the last field', '/items/item'],
        ['to as a param name', '$to/me/from/you'],
        ['item as a param name', '$item/title'],
        ['in the predicate', "/items[for='me']"],
        ['in the predicate', "/items[@for='me']"],
        ['in the predicate', "/items[item='me']"],
        ['in the predicate', "/items[@item='me']"],
        ['as an attribute name', '/items/@for'],
        ['as an attribute name', '/items/@item'],
        ['as an attribute name', '$item/@node'],
        ['as an attribute name', '$node/@for'],
        ['item in both param and path', '$item/items/item/title'],
        ['for in both param and path', '$for/items/for'],
        ['node in both param and path', '$node/elements/node'],
      ])('%s: %s', (_description, expression) => {
        parseWithoutErrors(expression);
      });
    });

    it('should report a parse error for an unclosed predicate', () => {
      const parsed = XPathSyntaxService.parse('/a[');

      expect(parsed.parseErrors.length).toBeGreaterThan(0);
    });
  });

  describe('isSimplePath()', () => {
    it.each([
      ['SourceField', 'an element path'],
      ['/ns0:ShipOrder/ns0:Item/ns0:Note', 'an absolute element path'],
      ['$Cart/items/item', 'a variable path'],
      ['@id', 'an attribute path'],
      ['../parentField', 'a parent reference'],
      ['attribute::id', 'an explicit attribute axis'],
      ['@id treat as attribute()', 'treat as returns its operand unchanged'],
      ['/union/except', 'union and except are element names, not operators'],
      ['/intersect', 'intersect is an element name, not an operator'],
      ['/ns0:Root/union', 'union is an element name, not an operator'],
      ['/_a', 'a step name starting with _ is read whole'],
      // Every fn:map/fn:string/etc. step generated for a JSON field carries this predicate
      // (see JsonSchemaField's constructor) purely to address the map entry by key, not to
      // filter among candidates — so it must not disqualify an otherwise-simple path.
      ["$Account-x/fn:map/fn:string[@key='Name']", 'JSON Schema field addressing'],
      ["fn:string[@key='Title']", 'JSON Schema field addressing'],
      ["$Account-x/fn:map/fn:map[@key='Address']/fn:string[@key='Street']", 'JSON Schema field addressing'],
      ["a[@key = 'x']", 'a JSON key predicate'],
      ["a[@key eq 'x']", 'a JSON key predicate'],
    ])('should return true for %s: %s', (expression) => {
      expect(XPathSyntaxService.isSimplePath(expression)).toBe(true);
    });

    it.each([
      ['-@id', 'an atomic operator makes it more than a path'],
      ['@id cast as xs:string', 'an atomic operator makes it more than a path'],
      ['@id castable as xs:integer', 'an atomic operator makes it more than a path'],
      ['@id to 3', 'an atomic operator makes it more than a path'],
      ['@*', 'a wildcard selects several nodes'],
      ['ns0:ShipTo/@*', 'a wildcard selects several nodes'],
      ['*', 'a wildcard selects several nodes'],
      ['ns0:*', 'a wildcard selects several nodes'],
      ['*:Name', 'a wildcard selects several nodes'],
      ['ancestor::x', 'an explicit non-child axis'],
      ['descendant::x', 'an explicit non-child axis'],
      ['', 'an empty expression'],
      ['   ', 'a whitespace expression'],
      ['/items/item[@id=1]', 'a predicate'],
      ['$Cart/items[1]', 'a predicate'],
      ['/items/item[@key=1]', 'the @key predicate is not a plain string-literal equality'],
      ["/items/item[@notKey='Name']", 'the @key predicate is not a plain string-literal equality'],
      ["/items/item[@key!='Name']", 'the @key predicate is not a plain string-literal equality'],
      ["/items/item[@key=concat('a','b')]", 'the @key predicate is not a plain string-literal equality'],
      ["/items/item[@key='a'][@other='b']", 'the @key predicate is not a plain string-literal equality'],
      ["a[@key = 'x', @key = 'y']", 'not a JSON key predicate'],
      ['a[@key]', 'not a JSON key predicate'],
      ["a[@key != 'x']", 'not a JSON key predicate'],
      ["a['x' = 'x']", 'not a JSON key predicate'],
      ["a[b/@key = 'x']", 'not a JSON key predicate'],
      ["a[key = 'x']", 'not a JSON key predicate'],
      ["a[@key[1] = 'x']", 'not a JSON key predicate'],
      ["a[@id = 'x']", 'not a JSON key predicate'],
      ["a[@ns0:key = 'x']", 'not a JSON key predicate'],
      ['a[@key = 1]', 'not a JSON key predicate'],
      ['a[@key = $v]', 'not a JSON key predicate'],
      ['concat(a, b)', 'a function'],
      ['upper-case(name)', 'a function'],
      ['count(items)', 'a function'],
      ['a + b', 'an operator'],
      ['a and b', 'an operator'],
      ['a = b', 'an operator'],
      ["Note != ''", 'an operator'],
      ['/a | /b', 'a union operator'],
      ['a union b', 'a union operator'],
      ['a intersect b', 'an intersect operator'],
      ['a except b', 'an except operator'],
      ['/a[', 'an invalid expression'],
      ['/a, /b', 'a sequence of paths'],
      ['/', 'the root path'],
      ['$var[1]/a', 'a filter expression with its own predicates'],
      ['.[1]/a', 'a filter expression with its own predicates'],
    ])('should return false for %s: %s', (expression) => {
      expect(XPathSyntaxService.isSimplePath(expression)).toBe(false);
    });
  });

  describe('isWildcardStep()', () => {
    it.each([['*'], ['@*'], ['ns0:*'], ['*:name']])('should return true for %s', (expression) => {
      expect(XPathSyntaxService.isWildcardStep(getFirstStep(expression))).toBe(true);
    });

    it.each([
      ['ns0:name', 'a named step'],
      ['$var', 'a step without a node test'],
    ])('should return false for %s: %s', (expression) => {
      expect(XPathSyntaxService.isWildcardStep(getFirstStep(expression))).toBe(false);
    });
  });
});
