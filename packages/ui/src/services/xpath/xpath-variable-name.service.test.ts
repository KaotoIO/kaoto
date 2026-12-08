import { PathExpression } from '../../models/datamapper';
import { NODE_SHAPE_EXPRESSIONS, tokenCoverageExpressions } from '../../stubs/datamapper/xpath-expressions';
import { XPath2Parser } from './2.0/xpath-2.0-parser';
import { XPathNodeType } from './syntaxtree/xpath-syntaxtree-model';
import { XPathUtil } from './syntaxtree/xpath-syntaxtree-util';
import { XPathFieldPathService } from './xpath-field-path.service';
import { XPathSyntaxService } from './xpath-syntax.service';
import { XPathVariableNameService } from './xpath-variable-name.service';

describe('XPathVariableNameService', () => {
  describe('extractVariableNames()', () => {
    const sortedNames = (expression: string, contextPath?: PathExpression) =>
      XPathVariableNameService.extractVariableNames(expression, contextPath).sort((a, b) => a.localeCompare(b));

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
      const contextPath = XPathFieldPathService.extractReferencedFieldPaths('$v/Item')[0];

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
        const exprNode = XPathSyntaxService.parse(expression).exprNode;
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
