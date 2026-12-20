import { IField, PrimitiveDocument } from '../../models/datamapper/document';
import { IFunctionDefinition } from '../../models/datamapper/mapping';
import { PathExpression, PathSegment, Predicate, XPathOutputKind } from '../../models/datamapper/xpath';
import { XPathFunctionCatalogService } from './catalog/xpath-function-catalog.service';
import { PathExpressionService } from './path-expression.service';
import { StepExprNode } from './syntaxtree/xpath-syntaxtree-model';
import { XPathFieldPathService } from './xpath-field-path.service';
import { FunctionGroup, ValidatedXPathParseResult, XPathParserResult } from './xpath-model';
import { XPathOutputKindService } from './xpath-output-kind.service';
import { XPathStepClassificationService } from './xpath-step-classification.service';
import { XPathSyntaxService } from './xpath-syntax.service';
import { XPathVariableNameService } from './xpath-variable-name.service';

/**
 * The collection of logic to parse/unparse XPath expressions.
 * The parse() method parses the XPath string and returns a syntax tree representation.
 * The other methods are used to introspect the parsed syntax tree and convert between
 * XPath expressions and DataMapper mapping model objects.
 * The path-expression algebra lives in {@link PathExpressionService} and parsing and the simple-path checks in {@link XPathSyntaxService}.
 * Output-kind classification lives in {@link XPathOutputKindService}, field-path extraction in
 * {@link XPathFieldPathService}, variable-name extraction in {@link XPathVariableNameService} and the rules for
 * which paths a field-path scan skips in {@link XPathStepClassificationService}.
 */
export class XPathService {
  /**
   * Parses an XPath expression string into a parser result.
   * Delegates to {@link XPathSyntaxService.parse}.
   * @param xpath XPath expression string to parse
   * @returns parser result with CST, errors, and expression node
   */
  static parse(xpath: string): XPathParserResult {
    return XPathSyntaxService.parse(xpath);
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
      XPathFieldPathService.extractReferencedFieldPathsFromExprNode(exprNode);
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
   * `[@key='literal']` predicate, which {@link XPathSyntaxService} recognizes as JSON Schema's
   * deterministic field-addressing convention (every `fn:map`/`fn:string`/etc. step generated for a
   * JSON field carries one) rather than an arbitrary, potentially ambiguous filter.
   * Delegates to {@link XPathSyntaxService.isSimplePath}.
   * @param expression XPath expression string to check
   */
  static isSimplePath(expression: string): boolean {
    return XPathSyntaxService.isSimplePath(expression);
  }

  /**
   * Whether the step tests names with a wildcard: `*`, `@*`, `ns:*` or `*:name`. The parser leaves the local
   * name of such a step empty; a `*` in the name or the prefix is recognized as well.
   * Delegates to {@link XPathSyntaxService.isWildcardStep}.
   */
  static isWildcardStep(step: StepExprNode): boolean {
    return XPathSyntaxService.isWildcardStep(step);
  }

  /**
   * Whether the result of `expression` writes attributes, children, both, or nothing into the element that
   * receives it, which decides where an `xsl:copy-of` of it may go (XTDE0410: attributes must precede children).
   * Only the parts that become the result are looked at, and each path is judged by its last step, so
   * `Item[@type = 'a']` and `string(@id)` write children while `@*`, `attribute::*` and `@node()` write
   * attributes, and so do namespace nodes (`namespace::*`), which XTDE0410 also requires before any child.
   * Anything that isn't a path writes children, including an operator that turns a path into atomic values
   * (`-@a`, `@a cast as xs:string`, `@a instance of attribute()`, `@a to 7`). A lex or parse error gives `CHILDREN`.
   * Delegates to {@link XPathOutputKindService.getOutputKind}.
   *
   * Known gaps, which only a hand-edited expression reaches, all reading as `CHILDREN`:
   * - `for … return`, which the syntax tree doesn't model, even when it returns attributes;
   * - variables and function calls, whose result can't be known statically;
   * - an `attribute()` or `namespace-node()` kind test without an axis, because the syntax tree drops kind tests;
   * - `ancestor-or-self::` / `descendant-or-self::` applied to an attribute step.
   * @param expression - the XPath expression, typically an `xsl:copy-of` `select`
   * @param getContextItemKind - the kind of the context item `.`, for example through an enclosing
   * `xsl:for-each`; without it, `.` is treated as writing children
   */
  static getOutputKind(expression: string, getContextItemKind?: () => XPathOutputKind): XPathOutputKind {
    return XPathOutputKindService.getOutputKind(expression, getContextItemKind);
  }

  /**
   * Combines the kinds of the parts that together make up one result, such as the operands of a union or the
   * children of an `xsl:if`. Empty parts are ignored, so a result with no other part is `EMPTY`. Any
   * `ATTRIBUTES_AND_CHILDREN`, or `ATTRIBUTES` together with `CHILDREN`, gives `ATTRIBUTES_AND_CHILDREN`.
   * Otherwise the single remaining kind wins.
   * Delegates to {@link XPathOutputKindService.combineOutputKinds}.
   * @param kinds - the kinds of the parts, in any order
   */
  static combineOutputKinds(kinds: XPathOutputKind[]): XPathOutputKind {
    return XPathOutputKindService.combineOutputKinds(kinds);
  }

  /**
   * Gets all XPath function definitions grouped by function category.
   * Delegates to {@link XPathFunctionCatalogService.getFunctionDefinitions}.
   * @returns record of function definitions organized by function group
   */
  static getXPathFunctionDefinitions(): Partial<Record<FunctionGroup, IFunctionDefinition[]>> {
    return XPathFunctionCatalogService.getFunctionDefinitions();
  }

  /**
   * Extracts PathExpression objects representing field paths in the XPath expression.
   * This is used to find all the source fields referred from the expression so that the mapping
   * lines in the DataMapper UI could be drawn. The ability to analyze XPath is limited.
   * When the contextPath argument is passed in, the generated PathExpression
   * will be a relative path from the context path.
   * Delegates to {@link XPathFieldPathService.extractReferencedFieldPaths}.
   * @param expression XPath expression string to parse
   * @param contextPath Optional context path for relative path generation
   */
  static extractReferencedFieldPaths(expression: string, contextPath?: PathExpression): PathExpression[] {
    return XPathFieldPathService.extractReferencedFieldPaths(expression, contextPath);
  }

  /**
   * Gets the path an `xsl:for-each` or `xsl:for-each-group` select gives its body: the first path
   * {@link extractReferencedFieldPaths} returns, or `undefined` when the select names none.
   * Delegates to {@link XPathFieldPathService.getLoopContextPath}.
   * @param expression the loop's select expression
   * @param contextPath Optional context path of the loop's parent
   */
  static getLoopContextPath(expression: string, contextPath?: PathExpression): PathExpression | undefined {
    return XPathFieldPathService.getLoopContextPath(expression, contextPath);
  }

  /**
   * Extracts all variable names referenced in an XPath expression.
   * Variable references are read from the syntax tree, binding names of `for` / `some` / `every` included. An
   * expression with a syntax error (for example XPath 3.0 syntax, valid in XSLT 3.0 stylesheets but rejected by
   * the 2.0 grammar) also contributes the names of its `$name` tokens. A path read against `contextPath` counts as
   * a reference to the variable `contextPath` is rooted at.
   * Delegates to {@link XPathVariableNameService.extractVariableNames}.
   * @param expression XPath expression string to parse
   * @param contextPath Optional context path the relative paths are read against
   * @returns the deduplicated variable names referenced, without `$`; a prefixed name is kept as written (`ns:v`)
   */
  static extractVariableNames(expression: string, contextPath?: PathExpression): string[] {
    return XPathVariableNameService.extractVariableNames(expression, contextPath);
  }

  /**
   * Tests if the field matches with the passed in PathSegment.
   * Delegates to {@link PathExpressionService.matchSegment}.
   * @param namespaces Namespace prefix to URI mapping
   * @param field Field to test
   * @param segment PathSegment to match against
   */
  static matchSegment(namespaces: { [p: string]: string }, field: IField, segment: PathSegment): boolean {
    return PathExpressionService.matchSegment(namespaces, field, segment);
  }

  /**
   * Generates PathExpression object representing the passed in document or field.
   * If contextPath is specified, this will return a relative path from the context path.
   * Delegates to {@link PathExpressionService.toPathExpression}.
   * @param namespaceMap Namespace prefix to URI mapping
   * @param source Document or field to convert to path expression
   * @param contextPath Optional context path for relative path generation
   */
  static toPathExpression(
    namespaceMap: { [p: string]: string },
    source: PrimitiveDocument | IField,
    contextPath?: PathExpression,
  ): PathExpression {
    return PathExpressionService.toPathExpression(namespaceMap, source, contextPath);
  }

  /**
   * Generates XPath string representation from the passed in PathExpression object.
   * This is used when drag and drop is performed in UI, so that the source field could be added into the XPath
   * expression. The ability to handle predicates is currently limited to supporting string literals.
   * Delegates to {@link PathExpressionService.toXPathString}.
   * @param pathExpression PathExpression object to convert to XPath string
   */
  static toXPathString(pathExpression: PathExpression): string {
    return PathExpressionService.toXPathString(pathExpression);
  }

  /**
   * Renders a single path segment as an XPath string using the prefix registered for `namespaceURI`.
   * Delegates to {@link PathExpressionService.toSegmentString}.
   * @param namespaceMap Namespace prefix to URI mapping
   * @param name Local name of the segment
   * @param namespaceURI Namespace URI of the segment
   * @param isAttribute Whether the segment is an attribute
   * @param predicates Predicates attached to the segment
   */
  static toSegmentString(
    namespaceMap: Record<string, string>,
    name: string,
    namespaceURI: string,
    isAttribute: boolean,
    predicates: Predicate[] = [],
  ): string {
    return PathExpressionService.toSegmentString(namespaceMap, name, namespaceURI, isAttribute, predicates);
  }

  /**
   * Adds a source field represented with the passed in PathExpression object into the expression.
   * For now it just adds it with a leading comma.
   * Delegates to {@link PathExpressionService.addSource}.
   * @param expression Existing XPath expression string
   * @param source PathExpression to add to the expression
   */
  static addSource(expression: string, source: PathExpression): string {
    return PathExpressionService.addSource(expression, source);
  }

  /**
   * Converts a relative path to an absolute path by resolving context paths, and normalizes its `..` steps.
   * A relative path without a context path is relative to the document root. An absolute path without `..`
   * steps is returned as is.
   * Delegates to {@link PathExpressionService.toAbsolutePath}.
   * @param relativePath PathExpression to convert to absolute
   * @returns absolute PathExpression
   */
  static toAbsolutePath(relativePath: PathExpression): PathExpression {
    return PathExpressionService.toAbsolutePath(relativePath);
  }
}
