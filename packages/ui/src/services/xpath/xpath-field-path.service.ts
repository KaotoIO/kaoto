import { PathExpression, PathSegment, Predicate, PredicateOperator } from '../../models/datamapper/xpath';
import { PathExpressionService } from './path-expression.service';
import {
  ExprNode,
  ExprSingleNode,
  FilterExprNode,
  PathExprNode,
  PredicateNode,
  StepExprNode,
  XPathNodeType,
} from './syntaxtree/xpath-syntaxtree-model';
import { XPathUtil } from './syntaxtree/xpath-syntaxtree-util';
import { XPathStepClassificationService } from './xpath-step-classification.service';
import { XPathSyntaxService } from './xpath-syntax.service';

/**
 * Extracts the source field paths an XPath expression references, as {@link PathExpression} objects, and the path an
 * `xsl:for-each` or `xsl:for-each-group` select gives its body.
 * `XPathService` is the public entry point; this class is internal to `services/xpath/`.
 */
export class XPathFieldPathService {
  /**
   * Extracts PathExpression objects representing field paths in the XPath expression.
   * This is used to find all the source fields referred from the expression so that the mapping
   * lines in the DataMapper UI could be drawn. The ability to analyze XPath is limited.
   * When the contextPath argument is passed in, the generated PathExpression
   * will be a relative path from the context path.
   * @param expression XPath expression string to parse
   * @param contextPath Optional context path for relative path generation
   */
  static extractReferencedFieldPaths(expression: string, contextPath?: PathExpression): PathExpression[] {
    const parsed = XPathSyntaxService.parse(expression);
    if (!parsed.exprNode) {
      return [];
    }
    return XPathFieldPathService.extractReferencedFieldPathsFromExprNode(parsed.exprNode, contextPath);
  }

  /**
   * Gets the path an `xsl:for-each` or `xsl:for-each-group` select gives its body: the first path
   * {@link extractReferencedFieldPaths} returns, or `undefined` when the select names none.
   * @param expression the loop's select expression
   * @param contextPath Optional context path of the loop's parent
   */
  static getLoopContextPath(expression: string, contextPath?: PathExpression): PathExpression | undefined {
    return XPathFieldPathService.extractReferencedFieldPaths(expression, contextPath)[0];
  }

  private static tryAddUniquePath(paths: PathExpression[], pathNode: PathExprNode, contextPath?: PathExpression): void {
    const pathExpr = XPathFieldPathService.extractPathExpression(pathNode, contextPath);
    if (!paths.some((comp) => PathExpressionService.matchPath(comp, pathExpr))) {
      paths.push(pathExpr);
    }
  }

  /**
   * Extracts the field paths referenced in a parsed expression: every path expression in the tree that
   * {@link XPathStepClassificationService.shouldSkipPath} does not skip, without paths that match one already found.
   * @param astNode parsed expression node
   * @param contextPath Optional context path the relative paths are read against
   */
  static extractReferencedFieldPathsFromExprNode(astNode: ExprNode, contextPath?: PathExpression): PathExpression[] {
    const pathExprNodes = XPathUtil.getAllNodesOfType(astNode, XPathNodeType.PathExpr);
    const paths: PathExpression[] = [];

    for (const pathNode of pathExprNodes) {
      if (XPathStepClassificationService.shouldSkipPath(pathNode)) {
        continue;
      }
      XPathFieldPathService.tryAddUniquePath(paths, pathNode, contextPath);
    }

    return paths;
  }

  private static handleEmptyPath(isRelative: boolean, contextPath?: PathExpression): PathExpression {
    return new PathExpression(isRelative ? contextPath : undefined, isRelative);
  }

  private static handleVarRefPath(pathNode: PathExprNode, varRef: string): PathExpression {
    const answer = new PathExpression();
    answer.isRelative = false;
    answer.documentReferenceName = varRef;
    XPathFieldPathService.addSegmentsFromSteps(answer, pathNode.steps, 1);
    return answer;
  }

  private static handleSingleContextItem(contextPath?: PathExpression): PathExpression {
    if (!contextPath) {
      const answer = new PathExpression();
      answer.isRelative = false;
      return answer;
    }
    const answer = new PathExpression();
    answer.isRelative = false;
    answer.documentReferenceName = contextPath.documentReferenceName;
    answer.pathSegments = [...contextPath.pathSegments];
    return answer;
  }

  private static handleContextItemPath(
    pathNode: PathExprNode,
    isRelative: boolean,
    contextPath?: PathExpression,
  ): PathExpression {
    if (pathNode.steps.length === 1) {
      return XPathFieldPathService.handleSingleContextItem(contextPath);
    }
    return XPathFieldPathService.handleSimplePath(pathNode, isRelative, contextPath, 1);
  }

  private static addSegmentsFromSteps(answer: PathExpression, steps: StepExprNode[], startIndex: number): void {
    for (let i = startIndex; i < steps.length; i++) {
      const stepNode = steps[i];
      if (stepNode.reverseStep?.isParentReference) {
        answer.pathSegments.push(new PathSegment('..', false));
      } else if (stepNode.nodeTest) {
        const segment = XPathFieldPathService.extractSegmentFromStepExpr(stepNode);
        if (segment) {
          answer.pathSegments.push(segment);
        }
      }
    }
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
  ): PathExpression {
    const answer = new PathExpression(isRelative ? contextPath : undefined, isRelative);
    XPathFieldPathService.addSegmentsFromSteps(answer, pathNode.steps, startIndex);
    return answer;
  }

  /**
   * Builds the path a path expression refers to. A relative path is read against `contextPath`, and a path starting
   * at a variable reference is rooted at that variable. A leading `.` step, or a leading function call followed by
   * more steps, contributes no segment.
   * @param pathNode path expression to read
   * @param contextPath Optional context path the relative path is read against
   */
  static extractPathExpression(pathNode: PathExprNode, contextPath?: PathExpression): PathExpression {
    const isRelative = !pathNode.isAbsolute;

    if (pathNode.steps.length === 0) {
      return XPathFieldPathService.handleEmptyPath(isRelative, contextPath);
    }

    const firstStep = pathNode.steps[0];
    if (!firstStep.filterExpr) {
      return XPathFieldPathService.handleSimplePath(pathNode, isRelative, contextPath);
    }

    const varRef = XPathFieldPathService.extractVarRefFromFilterExpr(firstStep.filterExpr);
    if (varRef) {
      return XPathFieldPathService.handleVarRefPath(pathNode, varRef);
    }

    const isContextItem = firstStep.filterExpr.primary.type === XPathNodeType.ContextItemExpr;
    if (isContextItem) {
      return XPathFieldPathService.handleContextItemPath(pathNode, isRelative, contextPath);
    }

    const isFunctionCall = firstStep.filterExpr.primary.type === XPathNodeType.FunctionCall;
    if (isFunctionCall && pathNode.steps.length > 1) {
      return XPathFieldPathService.handleSimplePath(pathNode, isRelative, contextPath, 1);
    }

    return XPathFieldPathService.handleSimplePath(pathNode, isRelative, contextPath);
  }

  /**
   * The local name of the variable the primary of `filterExpr` references, or `undefined` when the primary is not a
   * variable reference.
   * @param filterExpr filter expression of a step
   */
  static extractVarRefFromFilterExpr(filterExpr: FilterExprNode): string | undefined {
    if (filterExpr.primary.type === XPathNodeType.VarRef) {
      return filterExpr.primary.localName;
    }
    return undefined;
  }

  private static extractSegmentFromStepExpr(stepNode: StepExprNode): PathSegment | undefined {
    if (!stepNode.nodeTest) return undefined;

    const predicates = stepNode.predicates.map((predNode) => XPathFieldPathService.extractPredicate(predNode));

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
      const left = XPathFieldPathService.extractOperand(compNode.left);
      const right = compNode.right ? XPathFieldPathService.extractOperand(compNode.right) : '';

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
      return XPathFieldPathService.extractPathExpression(operand);
    }

    if (operand.type === XPathNodeType.Literal) {
      return String(operand.value);
    }

    return '';
  }
}
