import { IToken } from 'chevrotain';

import { PathExpression } from '../../models/datamapper/xpath';
import { XPath2Parser } from './2.0/xpath-2.0-parser';
import { ExprNode, XPathNodeType } from './syntaxtree/xpath-syntaxtree-model';
import { XPathUtil } from './syntaxtree/xpath-syntaxtree-util';
import { XPathFieldPathService } from './xpath-field-path.service';
import { XPathStepClassificationService } from './xpath-step-classification.service';
import { XPathSyntaxService } from './xpath-syntax.service';

/**
 * Extracts the names of the variables an XPath expression references.
 * `XPathService` is the public entry point; this class is internal to `services/xpath/`.
 */
export class XPathVariableNameService {
  /**
   * Extracts all variable names referenced in an XPath expression.
   * Variable references are read from the syntax tree, binding names of `for` / `some` / `every` included. An
   * expression with a syntax error (for example XPath 3.0 syntax, valid in XSLT 3.0 stylesheets but rejected by
   * the 2.0 grammar) also contributes the names of its `$name` tokens. A path read against `contextPath` counts as
   * a reference to the variable `contextPath` is rooted at.
   * @param expression XPath expression string to parse
   * @param contextPath Optional context path the relative paths are read against
   * @returns the deduplicated variable names referenced, without `$`; a prefixed name is kept as written (`ns:v`)
   */
  static extractVariableNames(expression: string, contextPath?: PathExpression): string[] {
    const parsed = XPathSyntaxService.parse(expression);
    const names = new Set<string>();
    if (parsed.exprNode) {
      for (const name of XPathVariableNameService.extractVariableNamesFromExprNode(parsed.exprNode)) names.add(name);
      for (const name of XPathVariableNameService.extractContextVariableNames(parsed.exprNode, contextPath))
        names.add(name);
    }
    if (parsed.lexErrors.length > 0 || parsed.parseErrors.length > 0) {
      for (const name of XPathVariableNameService.extractVariableNamesFromTokens(expression)) names.add(name);
    }
    return Array.from(names);
  }

  private static extractVariableNamesFromExprNode(exprNode: ExprNode): string[] {
    const names: string[] = [];
    for (const varRef of XPathUtil.getAllNodesOfType(exprNode, XPathNodeType.VarRef)) {
      names.push(varRef.prefix ? `${varRef.prefix}:${varRef.localName}` : varRef.localName);
    }
    return names;
  }

  private static extractContextVariableNames(exprNode: ExprNode, contextPath?: PathExpression): string[] {
    const names: string[] = [];
    for (const pathNode of XPathUtil.getAllNodesOfType(exprNode, XPathNodeType.PathExpr)) {
      if (XPathStepClassificationService.shouldSkipPath(pathNode)) continue;
      const filterExpr = pathNode.steps[0].filterExpr;
      if (filterExpr && XPathFieldPathService.extractVarRefFromFilterExpr(filterExpr)) continue;
      const name = XPathFieldPathService.extractPathExpression(pathNode, contextPath).documentReferenceName;
      if (name) names.push(name);
    }
    return names;
  }

  private static extractVariableNamesFromTokens(expression: string): string[] {
    const tokens = XPath2Parser.lexer.tokenize(expression).tokens;
    const names: string[] = [];
    for (let i = 0; i < tokens.length - 1; i++) {
      if (tokens[i].tokenType.name !== 'Dollar' || !XPathVariableNameService.isNameToken(tokens[i + 1])) continue;
      const localOrPrefix = tokens[i + 1].image;
      const colon = tokens[i + 2];
      const localName = tokens[i + 3];
      if (colon?.tokenType.name === 'Colon' && localName && XPathVariableNameService.isNameToken(localName)) {
        names.push(`${localOrPrefix}:${localName.image}`);
      } else {
        names.push(localOrPrefix);
      }
    }
    return names;
  }

  private static isNameToken(token: IToken): boolean {
    if (token.tokenType.name === 'NCName') return true;
    const longerAlt = token.tokenType.LONGER_ALT;
    if (!longerAlt) return false;
    const alternatives = Array.isArray(longerAlt) ? longerAlt : [longerAlt];
    return alternatives.some((alternative) => alternative.name === 'NCName');
  }
}
