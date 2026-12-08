import { XPathOutputKind } from '../../models/datamapper/xpath';
import {
  ExprNode,
  ExprSingleNode,
  PathExprNode,
  StepExprNode,
  XPathNodeType,
} from './syntaxtree/xpath-syntaxtree-model';
import { XPathUtil } from './syntaxtree/xpath-syntaxtree-util';
import { XPathSyntaxService } from './xpath-syntax.service';

/**
 * Classifies whether the result of an XPath expression writes attributes, children, both, or nothing into the element
 * that receives it.
 * `XPathService` is the public entry point; this class is internal to `services/xpath/`.
 */
export class XPathOutputKindService {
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
   * - `for … return`, which the syntax tree doesn't model, even when it returns attributes;
   * - variables and function calls, whose result can't be known statically;
   * - an `attribute()` or `namespace-node()` kind test without an axis, because the syntax tree drops kind tests;
   * - `ancestor-or-self::` / `descendant-or-self::` applied to an attribute step.
   * @param expression - the XPath expression, typically an `xsl:copy-of` `select`
   * @param getContextItemKind - the kind of the context item `.`, for example through an enclosing
   * `xsl:for-each`; without it, `.` is treated as writing children
   */
  static getOutputKind(expression: string, getContextItemKind?: () => XPathOutputKind): XPathOutputKind {
    const parsed = XPathSyntaxService.parse(expression);
    if (parsed.lexErrors.length > 0 || parsed.parseErrors.length > 0 || !parsed.exprNode) {
      return XPathOutputKind.CHILDREN;
    }
    return XPathOutputKindService.getResultsOutputKind(parsed.exprNode, getContextItemKind);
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
  ): XPathOutputKind {
    const kinds: XPathOutputKind[] = [];
    for (const result of XPathUtil.getResultExpressions(node)) {
      kinds.push(XPathOutputKindService.getResultOutputKind(result, getContextItemKind));
    }
    return XPathOutputKindService.combineOutputKinds(kinds);
  }

  private static getResultOutputKind(
    result: ExprSingleNode,
    getContextItemKind?: () => XPathOutputKind,
  ): XPathOutputKind {
    if (result.type === XPathNodeType.ParenthesizedExpr && !result.expr) return XPathOutputKind.EMPTY;
    if (result.type !== XPathNodeType.PathExpr) return XPathOutputKind.CHILDREN;
    if (result.steps.length === 0) return XPathOutputKind.CHILDREN;
    return XPathOutputKindService.getStepOutputKind(result, result.steps.length - 1, getContextItemKind);
  }

  private static getStepOutputKind(
    path: PathExprNode,
    index: number,
    getContextItemKind?: () => XPathOutputKind,
  ): XPathOutputKind {
    const step = path.steps[index];
    if (step.reverseStep) return XPathOutputKind.CHILDREN;
    if (step.isAttribute || step.axis === 'namespace') return XPathOutputKind.ATTRIBUTES;
    if (XPathOutputKindService.isSelfStep(step))
      return XPathOutputKindService.getPrecedingStepKind(path, index, getContextItemKind);
    const primary = step.filterExpr?.primary;
    if (primary?.type !== XPathNodeType.ParenthesizedExpr) return XPathOutputKind.CHILDREN;
    if (!primary.expr) return XPathOutputKind.EMPTY;
    return XPathOutputKindService.getResultsOutputKind(primary.expr, () =>
      XPathOutputKindService.getPrecedingStepKind(path, index, getContextItemKind),
    );
  }

  private static getPrecedingStepKind(
    path: PathExprNode,
    index: number,
    getContextItemKind?: () => XPathOutputKind,
  ): XPathOutputKind {
    if (index > 0) return XPathOutputKindService.getStepOutputKind(path, index - 1, getContextItemKind);
    if (path.isAbsolute || !getContextItemKind) return XPathOutputKind.CHILDREN;
    return getContextItemKind();
  }

  private static isSelfStep(step: StepExprNode): boolean {
    return step.axis === 'self' || step.filterExpr?.primary.type === XPathNodeType.ContextItemExpr;
  }
}
