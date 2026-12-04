import { IToken } from 'chevrotain';

import { IField, PrimitiveDocument } from '../../models/datamapper/document';
import { IFunctionDefinition } from '../../models/datamapper/mapping';
import {
  PathExpression,
  PathSegment,
  Predicate,
  PredicateOperator,
  PredicateOperatorSymbol,
  XPathOutputKind,
} from '../../models/datamapper/xpath';
import { DocumentUtilService } from '../document/document-util.service';
import { getPrefixForNamespaceURI } from '../namespace-util';
import { XPATH_2_0_FUNCTIONS } from './2.0/xpath-2.0-functions';
import { XPath2Parser } from './2.0/xpath-2.0-parser';
import { XPathFunctionCatalogService } from './catalog/xpath-function-catalog.service';
import { CstVisitor } from './syntaxtree/xpath-syntaxtree-cst-visitor';
import {
  ComparisonExprNode,
  ExprNode,
  ExprSingleNode,
  FilterExprNode,
  ForBinding,
  ForExprNode,
  LiteralNode,
  ParenthesizedExprNode,
  PathExprNode,
  PredicateNode,
  StepExprNode,
  VarRefNode,
  XPathNode,
  XPathNodeType,
} from './syntaxtree/xpath-syntaxtree-model';
import { XPathUtil } from './syntaxtree/xpath-syntaxtree-util';
import { FunctionGroup, ValidatedXPathParseResult, XPathParserResult } from './xpath-model';

/**
 * The collection of logic to parse/unparse XPath expressions.
 * The parse() method parses the XPath string and returns a syntax tree representation.
 * The other methods are used to introspect the parsed syntax tree and convert between
 * XPath expressions and DataMapper mapping model objects.
 */
export class XPathService {
  static readonly parser = new XPath2Parser();

  /**
   * Parses an XPath expression string into a parser result
   * @param xpath XPath expression string to parse
   * @returns parser result with CST, errors, and expression node
   */
  static parse(xpath: string): XPathParserResult {
    const cstResult = XPathService.parser.parseXPath(xpath);
    const exprNode = cstResult.cst ? CstVisitor.visit(cstResult.cst) : undefined;
    return { ...cstResult, exprNode };
  }

  /**
   * Validates an XPath expression and returns validation results
   * @param xpath XPath expression string to validate
   * @returns validation result with errors and warnings
   */
  static validate(xpath: string): ValidatedXPathParseResult {
    if (!xpath) {
      const answer = new ValidatedXPathParseResult();
      answer.warnings.push('Empty Expression');
      return answer;
    }
    const parserResult = XPathService.parse(xpath);
    const validationResult = new ValidatedXPathParseResult(parserResult);
    const exprNode = parserResult.exprNode;
    if (!exprNode) return validationResult;

    try {
      XPathService.extractReferencedFieldPathsFromExprNode(exprNode);
    } catch (error) {
      const errorString =
        'DataMapper internal error: failed to render a mapping line from a valid XPath expression: ' +
        (error instanceof Error ? error.message : String(error));
      validationResult.dataMapperErrors.push(errorString);
    }
    return validationResult;
  }

  /**
   * Checks whether an XPath expression string is a simple path (a single PathExpr with no functions,
   * operators, arithmetic, or predicates on any of its steps) — except a step may carry exactly one
   * `[@key='literal']` predicate, which {@link isJsonKeyPredicate} recognizes as JSON Schema's
   * deterministic field-addressing convention (every `fn:map`/`fn:string`/etc. step generated for a
   * JSON field carries one) rather than an arbitrary, potentially ambiguous filter.
   * @param expression XPath expression string to check
   */
  static isSimplePath(expression: string): boolean {
    if (!expression?.trim()) return false;
    const parsed = XPathService.parse(expression);
    if (parsed.lexErrors.length > 0 || parsed.parseErrors.length > 0 || !parsed.exprNode) return false;
    if (parsed.exprNode.expressions.length !== 1) return false;

    // A union/intersect/except combination parses to a CombineExpr, so this one check also
    // rejects `/a | /b` without having to inspect the raw CST for operator tokens.
    const singleExpr = parsed.exprNode.expressions[0];
    if (singleExpr.type !== XPathNodeType.PathExpr) return false;

    const pathNode = singleExpr as PathExprNode;
    if (pathNode.steps.length === 0) return false;

    return pathNode.steps.every(
      (step) =>
        (!step.axis || step.axis === 'child' || step.axis === 'attribute') &&
        (!step.reverseStep || step.reverseStep.isParentReference) &&
        !XPathService.isWildcardStep(step) &&
        XPathService.hasOnlyAllowedPredicates(step) &&
        XPathService.hasValidFilterExpr(step),
    );
  }

  /**
   * Whether the step tests names with a wildcard: `*`, `@*`, `ns:*` or `*:name`. The parser leaves the local
   * name of such a step empty; a `*` in the name or the prefix is recognized as well.
   */
  static isWildcardStep(step: StepExprNode): boolean {
    if (!step.nodeTest) return false;
    const { prefix, localName } = step.nodeTest;
    return !localName || localName === PathSegment.WILDCARD || prefix === PathSegment.WILDCARD;
  }

  /**
   * A step may carry no predicates, or exactly one `[@key='literal']` JSON key predicate
   * (see {@link isJsonKeyPredicate}); anything else disqualifies {@link isSimplePath}.
   */
  private static hasOnlyAllowedPredicates(step: StepExprNode): boolean {
    if (!step.predicates?.length) return true;
    return step.predicates.length === 1 && XPathService.isJsonKeyPredicate(step.predicates[0]);
  }

  /**
   * A step's filter expression (if any) must have no predicates of its own and must be
   * a bare variable reference or context item (e.g. `$var[...]` or `.[...]`).
   */
  private static hasValidFilterExpr(step: StepExprNode): boolean {
    if (!step.filterExpr) return true;
    if (step.filterExpr.predicates?.length) return false;

    return (
      step.filterExpr.primary.type === XPathNodeType.VarRef ||
      step.filterExpr.primary.type === XPathNodeType.ContextItemExpr
    );
  }

  /**
   * Recognizes a `[@key='literal']` predicate — the shape every JSON Schema field step carries
   * (see `JsonSchemaField`'s constructor), used only to address an `fn:map` entry by key, not to
   * filter among several candidates. Anything else (a non-literal RHS, a non-`key` attribute, a
   * non-equality operator) is treated as a real filter and left to disqualify {@link isSimplePath}.
   */
  private static isJsonKeyPredicate(predicate: PredicateNode): boolean {
    if (predicate.expr.expressions.length !== 1) return false;
    const expr = predicate.expr.expressions[0];
    if (expr.type !== XPathNodeType.ComparisonExpr) return false;
    const comparison = expr as ComparisonExprNode;
    if (comparison.operator !== PredicateOperator.Equal && comparison.operator !== PredicateOperator.Eq) return false;

    const left = comparison.left;
    if (left.type !== XPathNodeType.PathExpr) return false;
    if (left.steps.length !== 1) return false;
    const onlyStep = left.steps[0];
    if (!onlyStep.isAttribute || onlyStep.predicates.length > 0) return false;
    if (onlyStep.nodeTest?.localName !== 'key' || onlyStep.nodeTest.prefix) return false;

    return (
      comparison.right?.type === XPathNodeType.Literal && (comparison.right as LiteralNode).literalType === 'string'
    );
  }

  /**
   * Whether the result of `expression` writes attributes, children, both, or nothing into the element that
   * receives it, which decides where an `xsl:copy-of` of it may go (XTDE0410: attributes must precede children).
   * Only the parts that become the result are looked at ({@link XPathUtil.getResultExpressions}), and each path is
   * judged by its last step, so `Item[@type = 'a']` and `string(@id)` write children while `@*`, `attribute::*`
   * and `@node()` write attributes, and so do namespace nodes (`namespace::*`), which XTDE0410 also requires
   * before any child. Anything that isn't a path writes children, including an operator that turns a path into
   * atomic values (`-@a`, `@a cast as xs:string`, `@a instance of attribute()`, `@a to 7`). A lex or parse
   * error gives `CHILDREN`.
   *
   * Known gaps, which only a hand-edited expression reaches, all reading as `CHILDREN`:
   * - variables and function calls, whose result can't be known statically;
   * - an `attribute()` or `namespace-node()` kind test without an axis, because the syntax tree drops kind tests;
   * - `ancestor-or-self::` / `descendant-or-self::` applied to an attribute step.
   * @param expression - the XPath expression, typically an `xsl:copy-of` `select`
   * @param getContextItemKind - the kind of the context item `.`, for example through an enclosing
   * `xsl:for-each`; without it, `.` is treated as writing children
   */
  static getOutputKind(expression: string, getContextItemKind?: () => XPathOutputKind): XPathOutputKind {
    const parsed = XPathService.parse(expression);
    if (parsed.lexErrors.length > 0 || parsed.parseErrors.length > 0 || !parsed.exprNode) {
      return XPathOutputKind.CHILDREN;
    }
    const ambientContextItemKind = getContextItemKind ?? (() => XPathOutputKind.CHILDREN);
    return XPathService.getResultsOutputKind(parsed.exprNode, getContextItemKind, ambientContextItemKind);
  }

  /**
   * Combines the kinds of the parts that together make up one result, such as the operands of a union or the
   * children of an `xsl:if`. Empty parts are ignored, so a result with no other part is `EMPTY`. Any
   * `ATTRIBUTES_AND_CHILDREN`, or `ATTRIBUTES` together with `CHILDREN`, gives `ATTRIBUTES_AND_CHILDREN`.
   * Otherwise the single remaining kind wins.
   * @param kinds - the kinds of the parts, in any order
   */
  static combineOutputKinds(kinds: XPathOutputKind[]): XPathOutputKind {
    let hasAttributes = false;
    let hasChildren = false;
    for (const kind of kinds) {
      if (kind === XPathOutputKind.ATTRIBUTES_AND_CHILDREN) return XPathOutputKind.ATTRIBUTES_AND_CHILDREN;
      if (kind === XPathOutputKind.ATTRIBUTES) hasAttributes = true;
      if (kind === XPathOutputKind.CHILDREN) hasChildren = true;
    }
    if (hasAttributes && hasChildren) return XPathOutputKind.ATTRIBUTES_AND_CHILDREN;
    if (hasAttributes) return XPathOutputKind.ATTRIBUTES;
    if (hasChildren) return XPathOutputKind.CHILDREN;
    return XPathOutputKind.EMPTY;
  }

  private static getResultsOutputKind(
    node: ExprNode | ExprSingleNode,
    getContextItemKind?: () => XPathOutputKind,
    ambientContextItemKind?: () => XPathOutputKind,
  ): XPathOutputKind {
    const kinds: XPathOutputKind[] = [];
    for (const result of XPathUtil.getResultExpressions(node)) {
      kinds.push(XPathService.getResultOutputKind(result, getContextItemKind, ambientContextItemKind));
    }
    return XPathService.combineOutputKinds(kinds);
  }

  private static getResultOutputKind(
    result: ExprSingleNode,
    getContextItemKind?: () => XPathOutputKind,
    ambientContextItemKind?: () => XPathOutputKind,
  ): XPathOutputKind {
    if (result.type === XPathNodeType.ParenthesizedExpr && !result.expr) return XPathOutputKind.EMPTY;
    if (result.type !== XPathNodeType.PathExpr) return XPathOutputKind.CHILDREN;
    if (result.steps.length === 0) return XPathOutputKind.CHILDREN;
    return XPathService.getStepOutputKind(result, result.steps.length - 1, getContextItemKind, ambientContextItemKind);
  }

  /**
   * `getContextItemKind` is the kind immediately preceding `path.steps[index]`, overwritten on every
   * recursive descent (e.g. to the kind preceding a parenthesized step, once its own content is entered).
   * `ambientContextItemKind` is the opposite: the kind at the very top of the whole expression, forwarded
   * unchanged through every call. A range variable's `for $x in EXPR` is resolved with
   * {@link getContextBeforeNode}, which recomputes the kind at `EXPR`'s own lexical position from scratch;
   * passing it the live (overwritten) `getContextItemKind` instead would leak whatever step a sibling or
   * nested `for` happened to be entered through onto an unrelated outer binding.
   */
  private static getStepOutputKind(
    path: PathExprNode,
    index: number,
    getContextItemKind?: () => XPathOutputKind,
    ambientContextItemKind?: () => XPathOutputKind,
  ): XPathOutputKind {
    const step = path.steps[index];
    if (step.reverseStep) return XPathOutputKind.CHILDREN;
    if (step.isAttribute || step.axis === 'namespace') return XPathOutputKind.ATTRIBUTES;
    if (XPathService.isSelfStep(step)) {
      return XPathService.getPrecedingStepKind(path, index, getContextItemKind, ambientContextItemKind);
    }
    const primary = step.filterExpr?.primary;
    if (primary?.type === XPathNodeType.VarRef) {
      const binding = XPathService.resolveRangeVariableBinding(primary);
      if (binding) {
        const owningForExpr = binding.variable.parent as ForExprNode;
        const bindingContext = XPathService.getContextBeforeNode(owningForExpr, ambientContextItemKind);
        return XPathService.getResultsOutputKind(binding.inExpr, bindingContext, ambientContextItemKind);
      }
    }
    if (primary?.type !== XPathNodeType.ParenthesizedExpr) return XPathOutputKind.CHILDREN;
    if (!primary.expr) return XPathOutputKind.EMPTY;
    const getPrecedingKind = () =>
      XPathService.getPrecedingStepKind(path, index, getContextItemKind, ambientContextItemKind);
    return XPathService.getResultsOutputKind(primary.expr, getPrecedingKind, ambientContextItemKind);
  }

  private static getPrecedingStepKind(
    path: PathExprNode,
    index: number,
    getContextItemKind?: () => XPathOutputKind,
    ambientContextItemKind?: () => XPathOutputKind,
  ): XPathOutputKind {
    if (index > 0) return XPathService.getStepOutputKind(path, index - 1, getContextItemKind, ambientContextItemKind);
    if (path.isAbsolute || !getContextItemKind) return XPathOutputKind.CHILDREN;
    return getContextItemKind();
  }

  /**
   * The output kind immediately preceding `node`'s own lexical position, recomputed from `node.parent` rather
   * than from whatever `getContextItemKind` the caller's recursion happens to be carrying. Used to resolve a
   * `for` binding's own `.`, which depends on where the binding's `for` keyword is written, not on where the
   * variable happens to be referenced. Walks up through everything that doesn't change the context item
   * (`for`/`if`/predicates/parentheses/the `Expr` wrapper) until it either finds the step the walk started
   * inside — the kind right before that step — or runs out of ancestors, in which case the context item is
   * whatever it was at the top of the whole expression.
   */
  private static getContextBeforeNode(
    node: XPathNode,
    ambientContextItemKind?: () => XPathOutputKind,
  ): () => XPathOutputKind {
    let current = node;
    while (current.parent) {
      const parent = current.parent;
      if (parent.type === XPathNodeType.FilterExpr) {
        const stepNode = parent.parent as StepExprNode;
        const pathNode = stepNode.parent as PathExprNode;
        const index = pathNode.steps.indexOf(stepNode);
        return () =>
          XPathService.getPrecedingStepKind(
            pathNode,
            index,
            XPathService.getContextBeforeNode(pathNode, ambientContextItemKind),
            ambientContextItemKind,
          );
      }
      current = parent;
    }
    return ambientContextItemKind ?? (() => XPathOutputKind.CHILDREN);
  }

  private static isSelfStep(step: StepExprNode): boolean {
    return step.axis === 'self' || step.filterExpr?.primary.type === XPathNodeType.ContextItemExpr;
  }

  /**
   * Gets all XPath function definitions grouped by function category
   * @returns record of function definitions organized by function group
   */
  static getXPathFunctionDefinitions(): Partial<Record<FunctionGroup, IFunctionDefinition[]>> {
    return XPathFunctionCatalogService.getCatalog() ?? XPATH_2_0_FUNCTIONS;
  }

  /**
   * Extracts PathExpression objects representing all source field paths referenced in the XPath expression.
   * This is used to find all the source fields referred from the expression so that the mapping
   * lines in the DataMapper UI could be drawn and stale dependencies tracked.
   * When the contextPath argument is passed in, relative paths are read against the context path.
   * @param expression XPath expression string to parse
   * @param contextPath Optional context path for relative path generation
   */
  static extractReferencedFieldPaths(expression: string, contextPath?: PathExpression): PathExpression[] {
    const parsed = XPathService.parse(expression);
    if (!parsed.exprNode) {
      return [];
    }
    return XPathService.extractReferencedFieldPathsFromExprNode(parsed.exprNode, contextPath);
  }

  /**
   * Extracts the field paths that make up the evaluated result / output of the expression
   * (e.g. from the `return` clause of a `for` expression, branches of `if`, sequences, or single paths).
   * @param expression XPath expression string to parse
   * @param contextPath Optional context path for relative path generation
   */
  static extractOutputFieldPaths(expression: string, contextPath?: PathExpression): PathExpression[] {
    if (!expression?.trim()) return [];
    const parsed = XPathService.parse(expression);
    if (parsed.lexErrors.length > 0 || parsed.parseErrors.length > 0 || !parsed.exprNode) return [];

    const paths: PathExpression[] = [];
    for (const result of XPathUtil.getResultExpressions(parsed.exprNode)) {
      if (result.type === XPathNodeType.PathExpr && !XPathService.shouldSkipPath(result)) {
        XPathService.tryAddUniquePath(paths, result, contextPath);
      }
    }
    return paths;
  }

  /**
   * Resolves the loop context path for an `xsl:for-each` or `xsl:for-each-group` select expression.
   * If the select is a top-level `for` expression, evaluates its `return` path relative to `contextPath`.
   * Otherwise, returns the first field path that is not contained inside any `ForExpr` (preserving
   * loop context for `reverse(...)`, `distinct-values(...)`, `current-group()`, union, etc.). A
   * zero-step result is always treated as naming no field path here, unlike {@link shouldSkipPath}'s
   * other callers: `expression` can be one `toPathExpression` generated for a field that resolved to no
   * segments (e.g. one filtered out of the field stack as a wrapper), which then serializes to a bare
   * `/` that names nothing, rather than a deliberate reference to the document root.
   * @param expression - the loop select expression
   * @param contextPath - parent context path
   */
  static getLoopContextPath(expression: string, contextPath?: PathExpression): PathExpression | undefined {
    if (!expression?.trim()) return undefined;
    const parsed = XPathService.parse(expression);
    if (parsed.lexErrors.length > 0 || parsed.parseErrors.length > 0 || !parsed.exprNode) return undefined;

    if (parsed.exprNode.expressions.length === 1 && XPathService.isTopLevelForExpr(parsed.exprNode.expressions[0])) {
      const outputPaths = XPathService.extractOutputFieldPaths(expression, contextPath);
      return outputPaths.length > 0 ? outputPaths[0] : undefined;
    }

    const allPaths = XPathUtil.getAllNodesOfType(parsed.exprNode, XPathNodeType.PathExpr);
    for (const pathNode of allPaths) {
      if (pathNode.steps.length === 0) continue;
      if (XPathService.shouldSkipPath(pathNode)) continue;
      if (XPathService.isInsideForExpr(pathNode)) continue;
      const extracted = XPathService.extractPathExpression(pathNode, contextPath);
      if (extracted) return extracted;
    }

    return undefined;
  }

  /**
   * Whether `node` is a `for` expression once transparent grouping parentheses are unwrapped, e.g.
   * `(for $i in /A return $i)`, however many layers deep. `distinct-values(for …)` is not: a function call
   * isn't transparent grouping, so it's left for {@link getLoopContextPath}'s own fallback scan rather than
   * read as if its argument were the whole select.
   */
  private static isTopLevelForExpr(node: ExprSingleNode): boolean {
    if (node.type === XPathNodeType.ForExpr) return true;
    if (node.type !== XPathNodeType.PathExpr) return false;
    const primary = XPathUtil.getParenthesizedPrimary(node);
    if (primary?.expr?.expressions.length !== 1) return false;
    return XPathService.isTopLevelForExpr(primary.expr.expressions[0]);
  }

  private static isInsideForExpr(node: XPathNode): boolean {
    let current: XPathNode | undefined = node.parent;
    while (current) {
      if (current.type === XPathNodeType.ForExpr) return true;
      current = current.parent;
    }
    return false;
  }

  /**
   * Extracts all variable names referenced in an XPath expression.
   * Free stylesheet variable references are read from the syntax tree; range variables bound by `for` expressions
   * are excluded. An expression with a syntax error (for example XPath 3.0 syntax, valid in XSLT 3.0 stylesheets
   * but rejected by the 2.0 grammar) also contributes the names of its `$name` tokens. A path read against
   * `contextPath` counts as a reference to the variable `contextPath` is rooted at.
   * @param expression XPath expression string to parse
   * @param contextPath Optional context path the relative paths are read against
   * @returns the deduplicated variable names referenced, without `$`; a prefixed name is kept as written (`ns:v`)
   */
  static extractVariableNames(expression: string, contextPath?: PathExpression): string[] {
    const parsed = XPathService.parse(expression);
    const names = new Set<string>();
    if (parsed.exprNode) {
      for (const name of XPathService.extractVariableNamesFromExprNode(parsed.exprNode)) names.add(name);
      for (const name of XPathService.extractContextVariableNames(parsed.exprNode, contextPath)) names.add(name);
    }
    if (parsed.lexErrors.length > 0 || parsed.parseErrors.length > 0) {
      for (const name of XPathService.extractVariableNamesFromTokens(expression)) names.add(name);
    }
    return Array.from(names);
  }

  private static extractVariableNamesFromExprNode(exprNode: ExprNode): string[] {
    const names: string[] = [];
    for (const varRef of XPathUtil.getAllNodesOfType(exprNode, XPathNodeType.VarRef)) {
      if (XPathService.isRangeVariable(varRef)) continue;
      names.push(varRef.prefix ? `${varRef.prefix}:${varRef.localName}` : varRef.localName);
    }
    return names;
  }

  private static isRangeVariable(varRef: VarRefNode): boolean {
    if (varRef.parent?.type === XPathNodeType.ForExpr) {
      const forExpr = varRef.parent as ForExprNode;
      if (forExpr.bindings.some((b) => b.variable === varRef)) return true;
    }
    return !!XPathService.resolveRangeVariableBinding(varRef);
  }

  private static extractContextVariableNames(exprNode: ExprNode, contextPath?: PathExpression): string[] {
    const names: string[] = [];
    for (const pathNode of XPathUtil.getAllNodesOfType(exprNode, XPathNodeType.PathExpr)) {
      if (XPathService.shouldSkipPath(pathNode)) continue;
      const filterExpr = pathNode.steps[0]?.filterExpr;
      if (filterExpr && XPathService.extractVarRefFromFilterExpr(filterExpr)) continue;
      const pathExpr = XPathService.extractPathExpression(pathNode, contextPath);
      const name = pathExpr?.documentReferenceName;
      if (name) names.push(name);
    }
    return names;
  }

  private static extractVariableNamesFromTokens(expression: string): string[] {
    const tokens = XPath2Parser.lexer.tokenize(expression).tokens;
    const names: string[] = [];
    for (let i = 0; i < tokens.length - 1; i++) {
      if (tokens[i].tokenType.name !== 'Dollar' || !XPathService.isNameToken(tokens[i + 1])) continue;
      const localOrPrefix = tokens[i + 1].image;
      const colon = tokens[i + 2];
      const localName = tokens[i + 3];
      if (colon?.tokenType.name === 'Colon' && localName && XPathService.isNameToken(localName)) {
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

  /**
   * A parenthesized primary with a predicate, e.g. `($i)[@key='name']`, is kept as a meaningful result in
   * its own right rather than treated as a non-relevant grouping, the same way
   * {@link XPathUtil.getParenthesizedPrimary} keeps it from being unwrapped away as a result expression.
   */
  private static isNonRelevantFilterExpr(pathNode: PathExprNode): boolean {
    if (pathNode.steps.length !== 1) return false;
    const step = pathNode.steps[0];
    const filterExpr = step.filterExpr;
    if (!filterExpr) return false;
    if (filterExpr.primary.type === XPathNodeType.ParenthesizedExpr) {
      return step.predicates.length === 0 && filterExpr.predicates.length === 0;
    }
    return XPathService.isAtomicStep(step);
  }

  /**
   * Whether `step` yields atomic values rather than nodes — a literal, or a function call such as the
   * `string(.)` ending `/ns0:Order/ShipTo/string(.)`. {@link addSegmentsFromSteps} contributes no segment for
   * such a step, since it has no node test, so a path ending in one resolves to whatever its *preceding*
   * steps name; that is the right answer for a read dependency (`ShipTo` really is read) but the wrong one
   * for the identity of what the path returns, and callers that need the latter — {@link handleRangeVariablePath}
   * for a binding, {@link extractParenthesizedLeadingPath} for a grouped base — ask this before trusting it.
   */
  private static isAtomicStep(step: StepExprNode): boolean {
    const primaryType = step.filterExpr?.primary.type;
    return primaryType === XPathNodeType.Literal || primaryType === XPathNodeType.FunctionCall;
  }

  /**
   * Whether `pathNode` is nothing but a single atomic step ({@link isAtomicStep}), e.g. the `current()`
   * {@link unwrapParenthesizedPath} leaves as the base of `(current())/Item`.
   */
  private static namesNoFieldOfItsOwn(pathNode: PathExprNode): boolean {
    return pathNode.steps.length === 1 && XPathService.isAtomicStep(pathNode.steps[0]);
  }

  private static shouldSkipPath(pathNode: PathExprNode): boolean {
    return (
      (pathNode.steps.length === 0 && !pathNode.isAbsolute) ||
      XPathService.isPathInsidePredicate(pathNode) ||
      XPathService.isNonRelevantFilterExpr(pathNode)
    );
  }

  /**
   * Whether {@link extractPathExpression} will resolve `pathNode` through a range-variable binding, which
   * reads the binding relative to its own lexical position on its own, via {@link handleRangeVariablePath}'s
   * call to {@link getContextPathBeforeNode}. Localizing `contextPath` again for such a node, in
   * {@link tryAddUniquePath}, would apply that same positional lookup a second time on top of an
   * already-localized value, doubling any non-absolute prefix instead of resolving it once.
   *
   * Asked of the whole path, not just its first step, and built from the same two recognizers
   * {@link extractPathExpressionInternal} dispatches on ({@link trailingVarRefStep} first, then a leading
   * {@link extractLeadingVarRef}), in that order: a predicate that recognized fewer shapes than the dispatch
   * it is predicting — e.g. only the leading case, while `Y/$i` is claimed by the trailing one — would send
   * exactly those paths down the double-localizing route.
   */
  private static resolvesContextAtOwnPosition(pathNode: PathExprNode): boolean {
    if (pathNode.steps.length === 0) return false;
    if (XPathService.trailingVarRefStep(pathNode)) return true;
    const leadingVar = XPathService.extractLeadingVarRef(pathNode.steps[0]);
    return !!leadingVar && !!XPathService.resolveRangeVariableBinding(leadingVar.varRef);
  }

  /**
   * Adds `pathNode`'s resolved path to `paths` unless an equivalent one is already there. A plain named path
   * (e.g. a `for`'s own `inExpr`) is read relative to its own lexical position
   * ({@link getContextPathBeforeNode}) rather than the external `contextPath` the caller supplied, since that
   * position — not wherever the overall scan started from — is what a relative reference there actually
   * means; see {@link resolvesContextAtOwnPosition} for why a path resolved through a range-variable binding
   * is read against the unmodified `contextPath` instead. Equivalence is decided on each path's normalized absolute
   * address ({@link toAbsolutePath}), so e.g. `/A/(for $i in Item return $i/Title)` and
   * `/B/(for $j in Item return $j/Title)` are kept as two distinct fields (`/A/Item/Title`, `/B/Item/Title`)
   * even though both resolve to the same relative segments (`Item/Title`) under their own, different,
   * contexts; the path actually pushed keeps its original (possibly relative) representation for the caller.
   */
  private static tryAddUniquePath(paths: PathExpression[], pathNode: PathExprNode, contextPath?: PathExpression): void {
    const effectiveContext = XPathService.resolvesContextAtOwnPosition(pathNode)
      ? contextPath
      : XPathService.getContextPathBeforeNode(pathNode, contextPath, new Set<ForBinding>());
    const pathExpr = XPathService.extractPathExpression(pathNode, effectiveContext);
    if (!pathExpr) return;
    const absolute = XPathService.toAbsolutePath(pathExpr);
    if (!paths.some((existing) => XPathService.matchPath(XPathService.toAbsolutePath(existing), absolute))) {
      paths.push(pathExpr);
    }
  }

  private static extractReferencedFieldPathsFromExprNode(
    astNode: ExprNode,
    contextPath?: PathExpression,
  ): PathExpression[] {
    const pathExprNodes = XPathUtil.getAllNodesOfType(astNode, XPathNodeType.PathExpr);
    const paths: PathExpression[] = [];

    for (const pathNode of pathExprNodes) {
      if (XPathService.shouldSkipPath(pathNode)) {
        continue;
      }
      XPathService.tryAddUniquePath(paths, pathNode, contextPath);
    }

    return paths;
  }

  private static isPathInsidePredicate(pathNode: PathExprNode): boolean {
    let current: XPathNode | undefined = pathNode.parent;
    while (current) {
      if (current.type === XPathNodeType.Predicate) {
        return true;
      }
      current = current.parent;
    }
    return false;
  }

  private static handleEmptyPath(isRelative: boolean, contextPath?: PathExpression): PathExpression {
    return new PathExpression(isRelative ? contextPath : undefined, isRelative);
  }

  private static handleVarRefPath(pathNode: PathExprNode, varRef: string): PathExpression {
    const answer = new PathExpression();
    answer.isRelative = false;
    answer.documentReferenceName = varRef;
    XPathService.addSegmentsFromSteps(answer, pathNode.steps, 1);
    return answer;
  }

  private static handleSingleContextItem(contextPath?: PathExpression): PathExpression {
    if (!contextPath) {
      const answer = new PathExpression();
      answer.isRelative = false;
      return answer;
    }
    // Flattened first: `contextPath` itself may be relative to a further parent (e.g. a loop context built
    // from another relative context), and copying its segments directly, as opposed to an already-absolute
    // path, would silently drop everything above it.
    const absoluteContext = XPathService.toAbsolutePath(contextPath);
    const answer = new PathExpression();
    answer.isRelative = false;
    answer.documentReferenceName = absoluteContext.documentReferenceName;
    answer.pathSegments = [...absoluteContext.pathSegments];
    return answer;
  }

  private static handleContextItemPath(
    pathNode: PathExprNode,
    isRelative: boolean,
    contextPath?: PathExpression,
  ): PathExpression | undefined {
    if (pathNode.steps.length === 1) {
      return XPathService.handleSingleContextItem(contextPath);
    }
    return XPathService.handleSimplePath(pathNode, isRelative, contextPath, 1);
  }

  private static addSegmentsFromSteps(answer: PathExpression, steps: StepExprNode[], startIndex: number): void {
    for (let i = startIndex; i < steps.length; i++) {
      const stepNode = steps[i];
      if (stepNode.reverseStep?.isParentReference) {
        answer.pathSegments.push(new PathSegment('..', false));
      } else if (stepNode.nodeTest) {
        const segment = XPathService.extractSegmentFromStepExpr(stepNode);
        if (segment) {
          answer.pathSegments.push(segment);
        }
      }
    }
  }

  /**
   * `pathNode`'s own last step read as a reference to a bound range variable, or `undefined` when it isn't
   * one. Recognition goes through {@link extractLeadingVarRef}, the same recognizer every other caller uses,
   * so a parenthesized reference (`($i)`, however many layers) is the same trailing reference a bare `$i` is:
   * a recognizer that accepted only a direct `VarRef` here while {@link extractTrailingVarRefPath} resolved
   * the parenthesized form too would make the two disagree about which paths they even apply to.
   *
   * Returned rather than answered as a boolean so a binding whose own input isn't a path (e.g. `$i` ranging
   * over `1 to 3` in `for $i in 1 to 3 return /A/$i`) is never confused with "the last step isn't a range
   * variable, fall back to the preceding steps": once the last step really is a range-variable reference, it
   * alone decides what the whole path names, even when that identity turns out to be unresolvable — falling
   * back to the steps before it would silently substitute a path the expression never actually returns.
   */
  private static trailingVarRefStep(
    pathNode: PathExprNode,
  ): { varRef: VarRefNode; predicates: PredicateNode[] } | undefined {
    const lastStep = pathNode.steps[pathNode.steps.length - 1];
    const leadingVar = XPathService.extractLeadingVarRef(lastStep);
    if (!leadingVar || !XPathService.resolveRangeVariableBinding(leadingVar.varRef)) return undefined;
    return leadingVar;
  }

  /**
   * Resolves `pathNode` through a trailing range-variable step, e.g. the `$i` in `/A/Item/$i`:
   * {@link addSegmentsFromSteps} silently skips such a step since it has no node test, but the step names
   * the nodes its own `for` binds, which is what the path actually points to — the steps preceding it have
   * no bearing on that identity.
   */
  private static extractTrailingVarRefPath(
    pathNode: PathExprNode,
    trailingVar: { varRef: VarRefNode; predicates: PredicateNode[] },
    contextPath: PathExpression | undefined,
    visited: Set<ForBinding>,
  ): PathExpression | undefined {
    const lastStep = pathNode.steps[pathNode.steps.length - 1];
    const subPath: PathExprNode = {
      type: XPathNodeType.PathExpr,
      range: lastStep.range,
      isAbsolute: false,
      isDoubleSlash: false,
      steps: [lastStep],
    };
    return XPathService.extractLeadingVarRefPath(subPath, trailingVar, contextPath, visited);
  }

  /**
   * Builds a path from the steps of a path expression, starting at `startIndex`: 1 skips a leading `.` or function
   * call step, which names no field.
   */
  private static handleSimplePath(
    pathNode: PathExprNode,
    isRelative: boolean,
    contextPath?: PathExpression,
    startIndex = 0,
  ): PathExpression | undefined {
    const answer = new PathExpression(isRelative ? contextPath : undefined, isRelative);
    XPathService.addSegmentsFromSteps(answer, pathNode.steps, startIndex);
    return answer;
  }

  private static matchVariableBinding(
    bindings: ForBinding[],
    varRef: VarRefNode,
    maxIndexExclusive: number,
  ): ForBinding | undefined {
    const varPrefix = varRef.prefix || '';
    for (let i = maxIndexExclusive - 1; i >= 0; i--) {
      const b = bindings[i];
      if (b.variable.localName === varRef.localName && (b.variable.prefix || '') === varPrefix) {
        return b;
      }
    }
    return undefined;
  }

  private static findMatchingBindingInForExpr(
    forExpr: ForExprNode,
    currentChild: XPathNode,
    varRef: VarRefNode,
  ): ForBinding | undefined {
    if (currentChild === forExpr.returnExpr) {
      return XPathService.matchVariableBinding(forExpr.bindings, varRef, forExpr.bindings.length);
    }
    const bindingIndex = forExpr.bindings.findIndex((b) => b.inExpr === currentChild || b.variable === currentChild);
    if (bindingIndex > 0) {
      return XPathService.matchVariableBinding(forExpr.bindings, varRef, bindingIndex);
    }
    return undefined;
  }

  /**
   * Walks up from `varRef`'s own parent chain, never from a path built to represent it (e.g. the merged
   * path {@link unwrapParenthesizedPath} returns): a synthetic node has no `.parent`, so looking up from
   * one instead of the real `varRef` would make every enclosing binding invisible.
   */
  private static resolveRangeVariableBinding(varRef: VarRefNode): ForBinding | undefined {
    let currentChild: XPathNode = varRef;
    let currentParent: XPathNode | undefined = varRef.parent;

    while (currentParent) {
      if (currentParent.type === XPathNodeType.ForExpr) {
        const binding = XPathService.findMatchingBindingInForExpr(currentParent as ForExprNode, currentChild, varRef);
        if (binding) return binding;
      }
      currentChild = currentParent;
      currentParent = currentParent.parent;
    }
    return undefined;
  }

  /**
   * Unwraps a chain of parenthesized primaries down to the first non-parenthesized path, e.g. `(/A)/Item`
   * down to `/A`, or `($i)/B` down to `$i`. Each layer's own predicates and the steps that followed it are
   * kept separate, outermost layer first, rather than flattened into one merged path and one predicate
   * list: a predicate filters the segment its own layer resolves to (e.g. the second `fn:map` in
   * `(/fn:map/fn:map)[@key='person']/fn:string`), not whatever segment ends up last once every layer's
   * trailing steps have been appended. {@link resolveUnwrappedPath} applies the layers innermost first,
   * once the fully-unwrapped base has been resolved. `isAbsolute` is accumulated across every layer the
   * descent passes, not read from the outermost node alone: the unwrapped base `A` of `/(A)/Item` is written
   * without a leading slash of its own but is still read from the document root, and a slash can sit at any
   * depth — the one in `(/(A))/Item` belongs to the middle layer, and reading only the outermost node would
   * drop it and leave `A` resolving against the caller's context.
   */
  private static unwrapParenthesizedPath(node: ExprSingleNode):
    | {
        path: PathExprNode;
        isAbsolute: boolean;
        layers: { predicates: PredicateNode[]; trailingSteps: StepExprNode[] }[];
      }
    | undefined {
    let current: ExprSingleNode = node;
    let isAbsolute = false;
    const layers: { predicates: PredicateNode[]; trailingSteps: StepExprNode[] }[] = [];
    while (current.type === XPathNodeType.PathExpr) {
      isAbsolute ||= current.isAbsolute;
      const step = current.steps[0];
      const filterExpr = step?.filterExpr;
      if (filterExpr?.primary.type === XPathNodeType.ParenthesizedExpr) {
        if (filterExpr.primary.expr?.expressions.length !== 1) return undefined;
        layers.push({
          predicates: [...step.predicates, ...filterExpr.predicates],
          trailingSteps: current.steps.slice(1),
        });
        current = filterExpr.primary.expr.expressions[0];
        continue;
      }
      return { path: current, isAbsolute, layers };
    }
    return undefined;
  }

  private static extractNestedParenthesizedFilterExpr(
    primary: ParenthesizedExprNode,
    predicates: PredicateNode[],
  ): FilterExprNode | undefined {
    if (primary.expr?.expressions.length === 1 && primary.expr.expressions[0].type === XPathNodeType.PathExpr) {
      const innerPath = primary.expr.expressions[0];
      if (innerPath.steps.length === 1 && innerPath.steps[0].filterExpr) {
        predicates.push(...innerPath.steps[0].predicates);
        return innerPath.steps[0].filterExpr;
      }
    }
    return undefined;
  }

  private static extractLeadingVarRef(
    step: StepExprNode,
  ): { varRef: VarRefNode; predicates: PredicateNode[] } | undefined {
    let filterExpr = step.filterExpr;
    const predicates: PredicateNode[] = [...step.predicates];
    while (filterExpr) {
      predicates.push(...filterExpr.predicates);
      if (filterExpr.primary.type === XPathNodeType.VarRef) {
        return { varRef: filterExpr.primary, predicates };
      }
      if (filterExpr.primary.type === XPathNodeType.ParenthesizedExpr) {
        const nextFilterExpr = XPathService.extractNestedParenthesizedFilterExpr(filterExpr.primary, predicates);
        if (nextFilterExpr) {
          filterExpr = nextFilterExpr;
          continue;
        }
      }
      break;
    }
    return undefined;
  }

  /**
   * Whether `step`, taken alone, denotes a reference to a range variable — a bare `$i` or a predicated
   * `($i)[1]` — as opposed to any other filterExpr-based step: a function call (`string(.)`), a parenthesized
   * expression that isn't itself a variable, or a context item. Exposed for
   * {@link CopyOfPlacementService.resolvePathField}, which resolves a trailing step in isolation via
   * {@link extractPathExpression} and must reject a step that isn't really a variable reference before
   * treating the resolved path as the identity of the node the copy-of returns: `extractPathExpression` itself
   * correctly resolves other parenthesized content, e.g. a nested path, which is right for every other caller
   * but would otherwise make `(/ns0:Order/ShipTo/string(.))` — an atomic result — look like it names `ShipTo`.
   */
  static isVariableReferenceStep(step: StepExprNode): boolean {
    return !!XPathService.extractLeadingVarRef(step);
  }

  /**
   * Resolves the fully-unwrapped base of {@link unwrapParenthesizedPath}'s result and re-attaches its
   * layers, innermost first: each layer's own predicates land on the last segment resolved so far, then
   * its trailing steps are appended, before the next (more outer) layer's predicates are considered. This
   * keeps a predicate on the segment its own parenthesized primary resolves to, e.g. `person` on the
   * second `fn:map` in `(/fn:map/fn:map)[@key='person']/fn:string`, rather than on whatever the last
   * segment happens to be once every layer's steps are appended. When `isAbsolute` is set but `inExpr`
   * itself isn't (e.g. the unwrapped `A` of `/(A)/Item`), `contextPath` is ignored for the base: the
   * outer `/` already pins it to the document root regardless of what a caller supplied.
   */
  private static resolveUnwrappedPath(
    unwrapped: {
      path: PathExprNode;
      isAbsolute: boolean;
      layers: { predicates: PredicateNode[]; trailingSteps: StepExprNode[] }[];
    },
    contextPath: PathExpression | undefined,
    visited: Set<ForBinding>,
  ): PathExpression | undefined {
    const { path: inExpr, isAbsolute, layers } = unwrapped;
    if (XPathService.shouldSkipPath(inExpr)) return undefined;

    const effectiveInExpr = isAbsolute && !inExpr.isAbsolute ? { ...inExpr, isAbsolute: true } : inExpr;
    const baseResolved = XPathService.extractPathExpressionInternal(effectiveInExpr, contextPath, visited);
    if (!baseResolved) return undefined;

    const answer = new PathExpression();
    answer.isRelative = baseResolved.isRelative;
    answer.documentReferenceName = baseResolved.documentReferenceName;
    answer.contextPath = baseResolved.contextPath;
    answer.pathSegments = [...baseResolved.pathSegments];

    for (let i = layers.length - 1; i >= 0; i--) {
      if (!XPathService.attachPredicatesToLastSegment(answer, layers[i].predicates)) return undefined;
      XPathService.addSegmentsFromSteps(answer, layers[i].trailingSteps, 0);
    }
    return answer;
  }

  /**
   * Attaches `predicates` to the last segment of `answer`, in place. Returns `false` (attaching nothing)
   * only when there are predicates to attach but no segment to attach them to, e.g. `$doc` in
   * `for $i in $doc return $i[@key='name']/child`, where `$doc` resolves to a zero-segment reference:
   * silently dropping the predicate there would under-filter the result instead of correctly reporting
   * that the whole expression names no field path.
   */
  /**
   * Whether the last step {@link resolveUnwrappedPath} would resolve for `unwrapped` is an atomic one
   * ({@link isAtomicStep}) — the step that decides what the whole expression returns, as opposed to what it
   * reads along the way. Found by walking the layers in the order their trailing steps are appended
   * (innermost first, so the outermost layer's own trailing steps land last) and falling back to the
   * unwrapped base when no layer contributes a step of its own: `for $i in /A/ShipTo/string(.)` and
   * `for $i in (/A)/string(.)` both bind `$i` to a string, however faithfully `ShipTo` and `/A` are
   * resolved on the way there.
   */
  private static endsInAtomicStep(unwrapped: {
    path: PathExprNode;
    layers: { predicates: PredicateNode[]; trailingSteps: StepExprNode[] }[];
  }): boolean {
    for (const layer of unwrapped.layers) {
      if (layer.trailingSteps.length > 0) {
        return XPathService.isAtomicStep(layer.trailingSteps[layer.trailingSteps.length - 1]);
      }
    }
    const baseSteps = unwrapped.path.steps;
    return baseSteps.length > 0 && XPathService.isAtomicStep(baseSteps[baseSteps.length - 1]);
  }

  private static attachPredicatesToLastSegment(answer: PathExpression, predicates: PredicateNode[]): boolean {
    if (predicates.length === 0) return true;
    if (answer.pathSegments.length === 0) return false;
    const lastIndex = answer.pathSegments.length - 1;
    const lastSegment = answer.pathSegments[lastIndex];
    const extraPreds = predicates.map((p) => XPathService.extractPredicate(p));
    answer.pathSegments[lastIndex] = new PathSegment(lastSegment.name, lastSegment.isAttribute, lastSegment.prefix, [
      ...lastSegment.predicates,
      ...extraPreds,
    ]);
    return true;
  }

  /**
   * The contextPath a relative reference at `node`'s own lexical position should be read against:
   * `fallbackContextPath` when nothing encloses `node` in a path step of its own (e.g. a top-level `for`
   * binding), the resolved path of the steps preceding the nearest enclosing parenthesized step otherwise,
   * e.g. `/A` for the `Item` binding in `/A/(for $i in Item return $i/Title)`. The path-extraction
   * counterpart of {@link getContextBeforeNode}: a binding's own `inExpr` depends on where its `for` keyword
   * is written, not on `contextPath` as supplied to whatever triggered the resolution.
   */
  private static getContextPathBeforeNode(
    node: XPathNode,
    fallbackContextPath: PathExpression | undefined,
    visited: Set<ForBinding>,
  ): PathExpression | undefined {
    let current = node;
    while (current.parent) {
      const parent = current.parent;
      if (parent.type === XPathNodeType.FilterExpr) {
        const stepNode = parent.parent as StepExprNode;
        const pathNode = stepNode.parent as PathExprNode;
        const index = pathNode.steps.indexOf(stepNode);
        const outerContext = XPathService.getContextPathBeforeNode(pathNode, fallbackContextPath, visited);
        const prefix: PathExprNode = {
          type: XPathNodeType.PathExpr,
          range: pathNode.range,
          isAbsolute: pathNode.isAbsolute,
          isDoubleSlash: pathNode.isDoubleSlash,
          steps: pathNode.steps.slice(0, index),
        };
        return XPathService.extractPathExpressionInternal(prefix, outerContext, visited);
      }
      current = parent;
    }
    return fallbackContextPath;
  }

  private static handleRangeVariablePath(
    pathNode: PathExprNode,
    binding: ForBinding,
    contextPath?: PathExpression,
    visited = new Set<ForBinding>(),
    varPredicates: PredicateNode[] = [],
  ): PathExpression | undefined {
    if (visited.has(binding)) return undefined;
    visited.add(binding);
    // `visited` is an active recursion stack, not a once-ever-seen set: a binding referenced twice in
    // sequence (e.g. `$a` resolved once for `$b`'s own `inExpr`, then again for the outer `$a/Item` path) is
    // two independent resolutions, not a cycle, so the binding is released in `finally` once this call —
    // the only one actually on the stack for it — completes, including on every early return above.
    try {
      const unwrapped = XPathService.unwrapParenthesizedPath(binding.inExpr);
      if (!unwrapped) return undefined;
      if (XPathService.endsInAtomicStep(unwrapped)) return undefined;

      const owningForExpr = binding.variable.parent as ForExprNode;
      const bindingContext = XPathService.getContextPathBeforeNode(owningForExpr, contextPath, visited);
      const answer = XPathService.resolveUnwrappedPath(unwrapped, bindingContext, visited);
      if (!answer) return undefined;
      if (!XPathService.attachPredicatesToLastSegment(answer, varPredicates)) return undefined;

      XPathService.addSegmentsFromSteps(answer, pathNode.steps, 1);
      return answer;
    } finally {
      visited.delete(binding);
    }
  }

  /**
   * Resolves `pathNode` to a {@link PathExpression}, following a leading range-variable reference through its
   * `for` binding. Takes an already-parsed node directly, unlike {@link extractOutputFieldPaths} and
   * {@link extractReferencedFieldPaths}, which parse a string; use this when the caller already holds a node,
   * e.g. one produced by {@link XPathUtil.getResultExpressions}.
   * @param pathNode - the path to resolve
   * @param contextPath - the path a relative `pathNode` is read against
   */
  static extractPathExpression(pathNode: PathExprNode, contextPath?: PathExpression): PathExpression | undefined {
    return XPathService.extractPathExpressionInternal(pathNode, contextPath, new Set<ForBinding>());
  }

  private static extractLeadingVarRefPath(
    pathNode: PathExprNode,
    leadingVar: { varRef: VarRefNode; predicates: PredicateNode[] },
    contextPath?: PathExpression,
    visited = new Set<ForBinding>(),
  ): PathExpression | undefined {
    const { varRef: varRefNode, predicates: varPredicates } = leadingVar;
    const binding = XPathService.resolveRangeVariableBinding(varRefNode);
    if (binding) {
      return XPathService.handleRangeVariablePath(pathNode, binding, contextPath, visited, varPredicates);
    }
    const varRef = varRefNode.prefix ? `${varRefNode.prefix}:${varRefNode.localName}` : varRefNode.localName;
    return XPathService.handleVarRefPath(pathNode, varRef);
  }

  /**
   * Resolves a path whose first step is a parenthesized primary that isn't a (possibly nested) range
   * variable reference — {@link extractLeadingVarRef} already tried that and found none — e.g. the `(/A)`
   * in `(/A)/Item`. Unwrapped the same way a `for` binding's own `inExpr` is, so an absolute path kept in
   * parentheses is reported as the absolute path it names, rather than as a spurious path read relative to
   * `contextPath` once the wrapping parentheses make the leading step contribute no segment of its own.
   *
   * A base that names no field of its own is where this parts company with a binding, which is why
   * {@link resolveUnwrappedPath}'s own `undefined` is not simply passed on: for a binding, an `inExpr` that
   * yields atomic values means the variable names no node at all, but here the base is only the head of a
   * longer path, and the steps after it still name fields read from the ambient context — `(current())/Item`
   * is the `Item` children of the current node, exactly as the plain per-step resolution has always read it.
   */
  private static extractParenthesizedLeadingPath(
    pathNode: PathExprNode,
    contextPath?: PathExpression,
    visited = new Set<ForBinding>(),
  ): PathExpression | undefined {
    const unwrapped = XPathService.unwrapParenthesizedPath(pathNode);
    if (!unwrapped) return undefined;
    if (XPathService.namesNoFieldOfItsOwn(unwrapped.path)) {
      return XPathService.handleSimplePath(pathNode, !pathNode.isAbsolute, contextPath);
    }
    return XPathService.resolveUnwrappedPath(unwrapped, contextPath, visited);
  }

  private static extractPathExpressionInternal(
    pathNode: PathExprNode,
    contextPath?: PathExpression,
    visited = new Set<ForBinding>(),
  ): PathExpression | undefined {
    const isRelative = !pathNode.isAbsolute;

    if (pathNode.steps.length === 0) {
      return XPathService.handleEmptyPath(isRelative, contextPath);
    }

    // Checked before any other dispatch, including a leading range-variable or parenthesized step: whatever
    // the rest of `pathNode` looks like, a trailing range-variable reference alone decides what the whole
    // path names, e.g. the `$i` in `$a/Item/$i` or `(/A)/($i)` — see `trailingVarRefStep`.
    const trailingVar = XPathService.trailingVarRefStep(pathNode);
    if (trailingVar) {
      return XPathService.extractTrailingVarRefPath(pathNode, trailingVar, contextPath, visited);
    }

    const firstStep = pathNode.steps[0];
    const filterExpr = firstStep.filterExpr;
    if (!filterExpr) {
      return XPathService.handleSimplePath(pathNode, isRelative, contextPath);
    }

    const leadingVar = XPathService.extractLeadingVarRef(firstStep);
    if (leadingVar) {
      return XPathService.extractLeadingVarRefPath(pathNode, leadingVar, contextPath, visited);
    }

    if (filterExpr.primary.type === XPathNodeType.ParenthesizedExpr) {
      return XPathService.extractParenthesizedLeadingPath(pathNode, contextPath, visited);
    }

    const isContextItem = filterExpr.primary.type === XPathNodeType.ContextItemExpr;
    if (isContextItem) {
      return XPathService.handleContextItemPath(pathNode, isRelative, contextPath);
    }

    const isFunctionCall = filterExpr.primary.type === XPathNodeType.FunctionCall;
    if (isFunctionCall && pathNode.steps.length > 1) {
      return XPathService.handleSimplePath(pathNode, isRelative, contextPath, 1);
    }

    return XPathService.handleSimplePath(pathNode, isRelative, contextPath);
  }

  private static extractVarRefFromFilterExpr(filterExpr: FilterExprNode): string | undefined {
    if (filterExpr.primary.type === XPathNodeType.VarRef) {
      return filterExpr.primary.localName;
    }
    return undefined;
  }

  private static extractSegmentFromStepExpr(stepNode: StepExprNode): PathSegment | undefined {
    if (!stepNode.nodeTest) return undefined;

    const predicates = stepNode.predicates.map((predNode) => XPathService.extractPredicate(predNode));

    return new PathSegment(
      stepNode.nodeTest.localName || PathSegment.WILDCARD,
      stepNode.isAttribute,
      stepNode.nodeTest.prefix || '',
      predicates,
    );
  }

  private static extractPredicate(predicateNode: PredicateNode): Predicate {
    const comparisonNodes = XPathUtil.getAllNodesOfType(predicateNode, XPathNodeType.ComparisonExpr);

    if (comparisonNodes.length > 0) {
      const compNode = comparisonNodes[0];
      const left = XPathService.extractOperand(compNode.left);
      const right = compNode.right ? XPathService.extractOperand(compNode.right) : '';

      return new Predicate(left, compNode.operator, right);
    }

    return new Predicate('', PredicateOperator.Unknown, '');
  }

  /**
   * Any operand other than a path or a literal yields `''`, like a variable reference does: a predicate comparing
   * against a union of sequences, an arithmetic result or `@id cast as xs:integer` has no single
   * {@link PathExpression} to report.
   */
  private static extractOperand(operand: ExprSingleNode): PathExpression | string {
    if ('steps' in operand) {
      return XPathService.extractPathExpression(operand) ?? '';
    }

    if (operand.type === XPathNodeType.Literal) {
      return String(operand.value);
    }

    return '';
  }

  private static matchPath(path1: PathExpression, path2: PathExpression): boolean {
    if (
      path1.isRelative !== path2.isRelative ||
      path1.documentReferenceName !== path2.documentReferenceName ||
      path1.pathSegments.length !== path2.pathSegments.length
    ) {
      return false;
    }

    return !path1.pathSegments.some((path1Segment, index) => {
      const path2Segment = path2.pathSegments[index];
      if (
        path1Segment.name !== path2Segment.name ||
        path1Segment.prefix !== path2Segment.prefix ||
        path1Segment.isAttribute !== path2Segment.isAttribute ||
        path1Segment.predicates.length !== path2Segment.predicates.length
      ) {
        return true;
      }

      return path1Segment.predicates.find((path1Predicate, predicateIndex) => {
        const path2Predicate = path2Segment.predicates[predicateIndex];
        if (!path2Predicate) return false;

        return !XPathService.matchPredicate(path1Predicate, path2Predicate);
      });
    });
  }

  private static matchPredicate(predicate1: Predicate, predicate2: Predicate): boolean {
    if (predicate1.operator !== predicate2.operator) {
      return false;
    }

    let left1Match: boolean;
    if (typeof predicate1.left === 'string') {
      left1Match =
        (typeof predicate2.left === 'string' && predicate1.left === predicate2.left) ||
        (typeof predicate2.right === 'string' && predicate1.left === predicate2.right);
    } else {
      left1Match =
        (predicate2.left instanceof PathExpression && XPathService.matchPath(predicate1.left, predicate2.left)) ||
        (predicate2.right instanceof PathExpression && XPathService.matchPath(predicate1.left, predicate2.right));
    }

    let right1Match: boolean;
    if (typeof predicate1.right === 'string') {
      right1Match =
        (typeof predicate2.left === 'string' && predicate1.right === predicate2.left) ||
        (typeof predicate2.right === 'string' && predicate1.right === predicate2.right);
    } else {
      right1Match =
        (predicate2.left instanceof PathExpression && XPathService.matchPath(predicate1.right, predicate2.left)) ||
        (predicate2.right instanceof PathExpression && XPathService.matchPath(predicate1.right, predicate2.right));
    }

    return left1Match && right1Match;
  }

  /**
   * Tests if the field matches with the passed in PathSegment.
   * @param namespaces Namespace prefix to URI mapping
   * @param field Field to test
   * @param segment PathSegment to match against
   */
  static matchSegment(namespaces: { [p: string]: string }, field: IField, segment: PathSegment): boolean {
    const hasNamespace = !!segment.prefix;
    const namespaceUri = namespaces[segment.prefix];
    if ((hasNamespace && field.namespaceURI !== namespaceUri) || field.name !== segment.name) {
      return false;
    }

    return field.predicates.every((fieldPredicate) => {
      return segment.predicates.find((segmentPredicate) =>
        XPathService.matchPredicate(fieldPredicate, segmentPredicate),
      );
    });
  }

  /**
   * Generates PathExpression object representing the passed in document or field.
   * If contextPath is specified, this will return a relative path from the context path.
   * @param namespaceMap Namespace prefix to URI mapping
   * @param source Document or field to convert to path expression
   * @param contextPath Optional context path for relative path generation
   */
  static toPathExpression(
    namespaceMap: { [p: string]: string },
    source: PrimitiveDocument | IField,
    contextPath?: PathExpression,
  ): PathExpression {
    const doc = source.ownerDocument;
    const answer = new PathExpression(contextPath);
    answer.documentReferenceName = doc.getReferenceId(namespaceMap) || undefined;

    const parentAbsPath = contextPath && XPathService.toAbsolutePath(contextPath);
    const fieldStack = DocumentUtilService.getFieldStack(source, true)
      .reverse()
      .filter((f) => !f.wrapperKind);

    if (!parentAbsPath) {
      return fieldStack.reduce((acc, field) => {
        const segment = XPathService.extractSegmentFromField(namespaceMap, field);
        acc.pathSegments.push(segment);
        return acc;
      }, answer);
    }

    const sourceAbsPath = new PathExpression();
    sourceAbsPath.documentReferenceName = answer.documentReferenceName;
    for (const field of fieldStack) {
      const segment = XPathService.extractSegmentFromField(namespaceMap, field);
      sourceAbsPath.pathSegments.push(segment);
    }

    if (parentAbsPath.documentReferenceName !== sourceAbsPath.documentReferenceName) {
      answer.isRelative = false;
      answer.pathSegments = sourceAbsPath.pathSegments;
      return answer;
    }

    const contextSegments = parentAbsPath.pathSegments;
    const sourceSegments = sourceAbsPath.pathSegments;

    let commonLength = 0;
    while (
      commonLength < Math.min(contextSegments.length, sourceSegments.length) &&
      contextSegments[commonLength].name === sourceSegments[commonLength].name
    ) {
      commonLength++;
    }

    const parentRefsNeeded = contextSegments.length - commonLength;
    for (let i = 0; i < parentRefsNeeded; i++) {
      answer.pathSegments.push(new PathSegment('..', false));
    }

    for (let i = commonLength; i < sourceSegments.length; i++) {
      answer.pathSegments.push(sourceSegments[i]);
    }

    return answer;
  }

  private static extractSegmentFromField(namespaceMap: { [p: string]: string }, field: IField): PathSegment {
    return new PathSegment(
      field.name,
      field.isAttribute,
      getPrefixForNamespaceURI(field.namespaceURI, namespaceMap),
      field.predicates,
    );
  }

  /**
   * Generates XPath string representation from the passed in PathExpression object.
   * This is used when drag and drop is performed in UI, so that the source field could be added into the XPath
   * expression. The ability to handle predicates is currently limited to supporting string literals.
   * @param pathExpression PathExpression object to convert to XPath string
   */
  static toXPathString(pathExpression: PathExpression): string {
    if (pathExpression.isRelative && pathExpression.pathSegments.length === 0) {
      return '.';
    }

    let prefix = '';
    if (!pathExpression.isRelative) {
      prefix = pathExpression.documentReferenceName ? `$${pathExpression.documentReferenceName}` : '/';
    }

    return pathExpression.pathSegments.reduce((acc, segment, index) => {
      const segmentString = XPathService.segmentToXPathString(segment);
      const addSeparator =
        index !== 0 || (index === 0 && !pathExpression.isRelative && pathExpression.documentReferenceName);
      const separator = addSeparator ? '/' : '';
      return `${acc}${separator}${segmentString}`;
    }, prefix);
  }

  private static segmentToXPathString(segment: PathSegment): string {
    const qName = segment.prefix ? `${segment.prefix}:${segment.name}` : segment.name;
    const namePart = segment.isAttribute ? `@${qName}` : qName;

    const predicatesPart = segment.predicates.reduce((acc, predicate) => {
      const prefix = acc ? `${acc} and ` : '';
      const leftString =
        predicate.left instanceof PathExpression ? XPathService.toXPathString(predicate.left) : `'${predicate.left}'`;
      const operatorString = PredicateOperatorSymbol[predicate.operator as keyof typeof PredicateOperatorSymbol];
      const rightString =
        predicate.right instanceof PathExpression
          ? XPathService.toXPathString(predicate.right)
          : `'${predicate.right}'`;

      return `${prefix}${leftString}${operatorString}${rightString}`;
    }, '');

    return predicatesPart ? `${namePart}[${predicatesPart}]` : namePart;
  }

  /**
   * Adds a source field represented with the passed in PathExpression object into the expression.
   * For now it just adds it with a leading comma.
   * @param expression Existing XPath expression string
   * @param source PathExpression to add to the expression
   */
  static addSource(expression: string, source: PathExpression): string {
    const sourceString = XPathService.toXPathString(source);
    return expression ? `${expression}, ${sourceString}` : sourceString;
  }

  /**
   * Converts a relative path to an absolute path by resolving context paths, and normalizes its `..` steps.
   * A relative path without a context path is relative to the document root. An absolute path without `..`
   * steps is returned as is.
   * @param relativePath PathExpression to convert to absolute
   * @returns absolute PathExpression
   */
  static toAbsolutePath(relativePath: PathExpression): PathExpression {
    if (!relativePath.isRelative && !relativePath.pathSegments.some((segment) => segment.name === '..')) {
      return relativePath;
    }

    const answer = new PathExpression();
    answer.documentReferenceName = relativePath.documentReferenceName;
    answer.pathSegments = [...relativePath.pathSegments];

    let targetParentPath: PathExpression | undefined = relativePath.contextPath;
    while (targetParentPath) {
      answer.documentReferenceName = targetParentPath.documentReferenceName;
      answer.pathSegments.unshift(...targetParentPath.pathSegments);
      targetParentPath = targetParentPath.contextPath;
    }

    answer.pathSegments = XPathService.handleParentReferences(answer.pathSegments);

    return answer;
  }

  private static handleParentReferences(pathSegments: PathSegment[]): PathSegment[] {
    const processedSegments: PathSegment[] = [];
    for (const segment of pathSegments) {
      if (segment.name === '..') {
        if (processedSegments.length > 0) {
          processedSegments.pop();
        }
      } else {
        processedSegments.push(segment);
      }
    }
    return processedSegments;
  }
}
