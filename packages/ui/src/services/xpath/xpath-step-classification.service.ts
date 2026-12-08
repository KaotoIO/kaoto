import { PathExprNode, XPathNode, XPathNodeType } from './syntaxtree/xpath-syntaxtree-model';

/**
 * Decides which path expressions of a parsed XPath syntax tree a field-path scan skips: paths with no steps, paths
 * inside a predicate, and single steps whose primary is a literal, a function call or a parenthesized expression.
 * `XPathService` is the public entry point; this class is internal to `services/xpath/`.
 */
export class XPathStepClassificationService {
  private static isNonRelevantFilterExpr(pathNode: PathExprNode): boolean {
    if (pathNode.steps.length !== 1 || !pathNode.steps[0].filterExpr) {
      return false;
    }
    const primaryType = pathNode.steps[0].filterExpr.primary.type;
    return (
      primaryType === XPathNodeType.Literal ||
      primaryType === XPathNodeType.FunctionCall ||
      primaryType === XPathNodeType.ParenthesizedExpr
    );
  }

  /**
   * Whether a field-path scan skips `pathNode`: a path with no steps, a path inside a predicate, or a single step
   * whose filter-expression primary is a literal, a function call or a parenthesized expression.
   * @param pathNode path expression to test
   */
  static shouldSkipPath(pathNode: PathExprNode): boolean {
    return (
      pathNode.steps.length === 0 ||
      XPathStepClassificationService.isPathInsidePredicate(pathNode) ||
      XPathStepClassificationService.isNonRelevantFilterExpr(pathNode)
    );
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
}
