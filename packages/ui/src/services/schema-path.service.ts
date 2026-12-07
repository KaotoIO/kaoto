import { PathExpression, PathSegment } from '../models/datamapper';
import { IDocument, IField } from '../models/datamapper/document';
import { DocumentUtilService } from './document/document-util.service';
import { ensureNamespaceRegistered, getPrefixForNamespaceURI } from './namespace-util';
import { computeStringFingerprint } from './schema-fingerprint';
import { XPathService } from './xpath/xpath.service';

export type SchemaPathSegment =
  | { kind: 'element'; segment: string }
  | { kind: 'choice'; index: number }
  | { kind: 'abstract'; index: number }
  | { kind: 'sequence'; index: number };

/**
 * Outcome of resolving a persisted `schemaPath` against a document tree.
 *
 * - `exact` — the stored path resolved as written, and the identity check (if any) accepted it.
 * - `healed` — the stored path no longer matched, but exactly one field matched once synthetic
 *   wrapper segments were allowed to shift. `healedPath` is the path that field has now.
 * - `ambiguous` — more than one field matched. The override is not applied: landing on the wrong
 *   field is worse than not restoring at all, because the user cannot tell the two apart.
 * - `exhausted` — the search outgrew its budget before it could answer. Reported apart from
 *   `ambiguous` so the user is not told several fields match when that was never established.
 * - `unresolved` — nothing matched.
 */
export type SchemaPathResolution =
  | { status: 'exact'; field: IField }
  | { status: 'healed'; field: IField; healedPath: string }
  | { status: 'ambiguous' }
  | { status: 'exhausted' }
  | { status: 'unresolved' };

export interface ResolveFieldOptions {
  /**
   * Identity evidence the caller holds about the field the path was recorded for, e.g. the name of
   * the choice member a selection pointed at. A resolved field the predicate rejects is treated as
   * the wrong field, not as a match.
   */
  accept?: (field: IField) => boolean;
  /**
   * Set when the schema is not known to be the one the path was recorded against — because it
   * changed, or because nothing says it did not. An exact match is then no longer proof of
   * identity, so alternatives are searched even when the path resolves, and a field is accepted
   * only when it is the single candidate.
   */
  strict?: boolean;
}

/**
 * Upper bound on how many times a tolerant search takes a node off its frontier, summed over all
 * segments. Each pop also walks that node's synthetic closure, which is not counted, so total work
 * is this bound times the wrappers reachable from one node — bounded by schema size, not constant.
 *
 * A budget on accumulated work rather than on how wide the search gets at any one point: a wrapper
 * segment legitimately fans out to every compositor under a parent — hundreds of them in a large
 * schema — and the element segment that follows collapses that back to one. Capping the width
 * would abandon exactly those searches, which are the ones most worth completing.
 */
const SEARCH_VISIT_BUDGET = 5000;

/** The search ran out of budget, so a confident match cannot be told from a coincidence. */
const TOO_MANY_CANDIDATES = Symbol('tooManyCandidates');

/**
 * Service for schema path string operations: parsing, building, and navigation.
 *
 * A schema path (e.g. `/ns0:Root/{choice:0}`) is a serializable path format mixing
 * XPath-style element segments, `{choice:N}` compositor indices, and `{abstract:N}`
 * abstract element wrapper indices. It is intentionally distinct from XPath to avoid
 * ambiguity with XPath predicates.
 *
 * `{choice:N}` represents the N-th `xs:choice` compositor among its siblings.
 * `{abstract:N}` represents the N-th abstract element wrapper among its siblings.
 * Both are synthetic nodes that have no counterpart in XPath or XSLT output — they
 * exist only in the schema/visual tree to hold candidate members for selection.
 *
 * Examples:
 * - `/ns0:Root/{choice:0}` — single choice under Root
 * - `/ns0:Root/{choice:0}` and `/ns0:Root/{choice:1}` — sibling choices
 * - `/ns0:Root/{choice:0}/ns0:Option1/{choice:0}` — choice nested via element
 * - `/ns0:Root/{choice:0}/{choice:0}` — choice directly nested in choice
 * - `/ns0:Root/{abstract:0}` — single abstract element wrapper under Root
 * - `/ns0:Root/{abstract:0}/ns0:Cat` — concrete candidate under abstract wrapper
 *
 * @see DocumentUtilService for choice/abstract selection processing and mutation
 * @see FieldOverrideService for high-level orchestration
 * @see IChoiceSelection holds schema path to persist choice selection into DataMapper Metadata
 */
export class SchemaPathService {
  private static readonly CHOICE_SEGMENT_REGEX = /^\{choice:(\d+)}$/;
  private static readonly ABSTRACT_SEGMENT_REGEX = /^\{abstract:(\d+)}$/;
  private static readonly SEQUENCE_SEGMENT_REGEX = /^\{sequence:(\d+)}$/;
  /**
   * Parses a schema path string into an array of typed segments.
   *
   * @param schemaPath - The schema path string (e.g. `/ns0:Root/{choice:0}`, `/ns0:Root/{abstract:0}`)
   * @returns Array of segments: `{ kind: 'element' }`, `{ kind: 'choice', index }`, or `{ kind: 'abstract', index }`
   */
  static parse(schemaPath: string): SchemaPathSegment[] {
    const parts = schemaPath.split('/').filter((p) => p.length > 0);
    const segments: SchemaPathSegment[] = [];
    for (const part of parts) {
      const choiceMatch = SchemaPathService.CHOICE_SEGMENT_REGEX.exec(part);
      if (choiceMatch) {
        segments.push({ kind: 'choice', index: Number.parseInt(choiceMatch[1], 10) });
        continue;
      }
      const abstractMatch = SchemaPathService.ABSTRACT_SEGMENT_REGEX.exec(part);
      if (abstractMatch) {
        segments.push({ kind: 'abstract', index: Number.parseInt(abstractMatch[1], 10) });
        continue;
      }
      const sequenceMatch = SchemaPathService.SEQUENCE_SEGMENT_REGEX.exec(part);
      if (sequenceMatch) {
        segments.push({ kind: 'sequence', index: Number.parseInt(sequenceMatch[1], 10) });
        continue;
      }
      segments.push({ kind: 'element', segment: part });
    }
    return segments;
  }

  /**
   * Builds a schema path string from a field and its ancestor chain.
   * Choice wrapper fields produce `{choice:N}` segments, abstract wrapper fields
   * produce `{abstract:N}` segments, and regular fields produce XPath-style element segments.
   *
   * Note: may mutate `namespaceMap` by registering prefixes for encountered namespace URIs.
   *
   * @param field - The field to build the path for
   * @param namespaceMap - Namespace prefix to URI mapping for segment generation
   * @returns Schema path string (e.g. `/ns0:Root/{choice:0}`, `/ns0:Root/{abstract:0}`)
   */
  static build(field: IField, namespaceMap: Record<string, string>): string {
    const fieldStack = DocumentUtilService.getFieldStack(field, true).reverse();
    const segments: string[] = [];
    for (const f of fieldStack) {
      if (f.wrapperKind) {
        segments.push(
          `{${f.wrapperKind}:${SchemaPathService.getSiblingIndex(f, (sibling) => sibling.wrapperKind === f.wrapperKind)}}`,
        );
      } else {
        segments.push(SchemaPathService.buildElementSegment(f, namespaceMap));
      }
    }
    return '/' + segments.join('/');
  }

  /**
   * Builds a human-readable display path for use in the Field Override modal.
   *
   * Unlike {@link build}/{@link buildOriginal}, this path is for UI display only — not
   * for matching against persisted definitions. Choice wrappers emit `{choice:N}` segments.
   * Abstract wrappers are collapsed: when the next field in the stack is a child of the
   * wrapper, the wrapper segment is skipped; otherwise the selected candidate (via
   * `selectedMemberQName`) replaces the wrapper segment.
   *
   * Note: mutates `namespaceMap` by registering prefixes for encountered namespace URIs.
   */
  static formatDisplayPath(field: IField, namespaceMap: Record<string, string>): string {
    const fieldStack = DocumentUtilService.getFieldStack(field, true).reverse();
    for (const f of fieldStack) {
      ensureNamespaceRegistered(f.namespaceURI, namespaceMap, f.namespacePrefix ?? undefined);
    }
    const segments: string[] = [];
    const lastIndex = fieldStack.length - 1;
    for (let i = 0; i <= lastIndex; i++) {
      const f = fieldStack[i];
      if (f.wrapperKind === 'sequence') {
        continue;
      } else if (f.wrapperKind === 'choice') {
        segments.push(
          `{choice:${SchemaPathService.getSiblingIndex(f, (sibling) => sibling.wrapperKind === 'choice')}}`,
        );
      } else if (f.wrapperKind === 'abstract' && i < lastIndex) {
        i++;
        segments.push(SchemaPathService.buildElementSegment(fieldStack[i], namespaceMap));
      } else if (f.wrapperKind === 'abstract') {
        const selectedMember = DocumentUtilService.getSelectedMember(f);
        if (selectedMember) {
          ensureNamespaceRegistered(
            selectedMember.namespaceURI,
            namespaceMap,
            selectedMember.namespacePrefix ?? undefined,
          );
          segments.push(SchemaPathService.buildElementSegment(selectedMember, namespaceMap));
        } else {
          segments.push(SchemaPathService.buildElementSegment(f, namespaceMap));
        }
      } else {
        segments.push(SchemaPathService.buildElementSegment(f, namespaceMap));
      }
    }
    return '/' + segments.join('/');
  }

  private static getSiblingIndex(field: IField, getTestFlag: (sibling: IField) => boolean | undefined): number {
    let index = 0;
    for (const sibling of field.parent.fields) {
      if (sibling === field) break;
      if (getTestFlag(sibling)) index++;
    }
    return index;
  }

  private static buildElementSegment(field: IField, namespaceMap: Record<string, string>): string {
    return SchemaPathService.toSegmentString(
      field,
      field.name,
      field.namespaceURI,
      field.namespacePrefix,
      namespaceMap,
    );
  }

  /**
   * Element segment under the member's declared name, so a field that has been substituted still
   * describes as what the schema calls it rather than as what it was swapped for. Substitution
   * overwrites `field.name` in place and keeps the declared name on `originalField`.
   */
  private static buildDeclaredElementSegment(field: IField, namespaceMap: Record<string, string>): string {
    const declared = field.originalField;
    return declared
      ? SchemaPathService.toSegmentString(
          field,
          declared.name,
          declared.namespaceURI,
          declared.namespacePrefix,
          namespaceMap,
        )
      : SchemaPathService.buildElementSegment(field, namespaceMap);
  }

  /** Note: may mutate `namespaceMap` by registering a prefix for the namespace URI. */
  private static toSegmentString(
    field: IField,
    name: string,
    namespaceURI: string,
    namespacePrefix: string | null | undefined,
    namespaceMap: Record<string, string>,
  ): string {
    ensureNamespaceRegistered(namespaceURI, namespaceMap, namespacePrefix ?? undefined);
    const nsPrefix = getPrefixForNamespaceURI(namespaceURI, namespaceMap);
    const segment = new PathSegment(name, field.isAttribute, nsPrefix, field.predicates);
    const pathExpr = new PathExpression(undefined, true);
    pathExpr.pathSegments = [segment];
    return XPathService.toXPathString(pathExpr);
  }

  /**
   * Builds a schema path string using the field's original (pre-substitution) name for the terminal segment.
   * Falls back to {@link build} when the field has no `originalField`.
   *
   * @param field - The (possibly substituted) field to build the path for
   * @param namespaceMap - Namespace prefix to URI mapping for segment generation
   * @returns Schema path string using the original wire name for the terminal segment
   */
  static buildOriginal(field: IField, namespaceMap: Record<string, string>): string {
    if (!field.originalField) {
      return SchemaPathService.build(field, namespaceMap);
    }
    const fieldStack = DocumentUtilService.getFieldStack(field, true).reverse();
    const segments: string[] = [];
    const lastIndex = fieldStack.length - 1;
    for (let i = 0; i <= lastIndex; i++) {
      const f = fieldStack[i];
      if (i === lastIndex) {
        const origName = field.originalField.name;
        const origNsURI = field.originalField.namespaceURI;
        const nsPrefix = getPrefixForNamespaceURI(origNsURI, namespaceMap);
        const segment = new PathSegment(origName, f.isAttribute, nsPrefix, f.predicates);
        const pathExpr = new PathExpression(undefined, true);
        pathExpr.pathSegments = [segment];
        segments.push(XPathService.toXPathString(pathExpr));
      } else if (f.wrapperKind) {
        segments.push(
          `{${f.wrapperKind}:${SchemaPathService.getSiblingIndex(f, (sibling) => sibling.wrapperKind === f.wrapperKind)}}`,
        );
      } else {
        segments.push(SchemaPathService.buildElementSegment(f, namespaceMap));
      }
    }
    return '/' + segments.join('/');
  }

  /**
   * Navigates to any field in a document tree using a schema path.
   *
   * Resolves the path exactly as written. Callers restoring persisted overrides should use
   * {@link resolveField} instead, which distinguishes a match it can vouch for from one it cannot.
   *
   * @param document - The document to navigate in
   * @param schemaPath - The schema path string identifying the field
   * @param namespaceMap - Namespace prefix to URI mapping for element segment resolution
   * @returns The field if found, undefined otherwise
   */
  static navigateToField(
    document: IDocument,
    schemaPath: string,
    namespaceMap: Record<string, string>,
  ): IField | undefined {
    const segments = SchemaPathService.parse(schemaPath);
    if (segments.length === 0) return undefined;
    return SchemaPathService.navigateSegments(document, segments, namespaceMap);
  }

  /**
   * Builds a descriptor identifying a wrapper member, used to verify that a persisted selection
   * still points at the member it was recorded for.
   *
   * Named members are described by their element segment. A member that is itself a wrapper has no
   * name of its own, and its kind alone does not identify it: `<xs:choice>` of several
   * `<xs:sequence>` branches is a mainstream idiom, and the parser gives each branch its own
   * `wrapperKind: 'sequence'` field (see `populateSequenceInChoice`), so every branch would
   * describe alike and a selection could be restored onto a branch the user never chose. Such a
   * member is therefore described by its kind plus the members it holds.
   *
   * @param member - A direct child of a wrapper field
   * @param namespaceMap - Namespace prefix to URI mapping for segment generation
   */
  static describeMember(member: IField, namespaceMap: Record<string, string>): string {
    if (!member.wrapperKind) return SchemaPathService.buildDeclaredElementSegment(member, namespaceMap);

    // Hashed rather than spelled out, and over the whole subtree rather than a prefix of it.
    // Truncating, or describing a nested wrapper by its kind, leaves branches that differ only
    // past the cut-off describing alike — and two branches that describe alike are two branches a
    // selection can be restored onto interchangeably. Only genuinely identical branches collide
    // now, and those are indistinguishable by any signature.
    return `{${member.wrapperKind}:${computeStringFingerprint(
      SchemaPathService.buildMemberSignature(member, namespaceMap),
    )}}`;
  }

  /** Depth-first rendering of everything that distinguishes one wrapper branch from another. */
  private static buildMemberSignature(field: IField, namespaceMap: Record<string, string>): string {
    SchemaPathService.ensureChildrenResolved(field);
    const own = field.wrapperKind
      ? `{${field.wrapperKind}}`
      : SchemaPathService.buildDeclaredElementSegment(field, namespaceMap);
    if (field.fields.length === 0) return own;
    const children = field.fields.map((child) => SchemaPathService.buildMemberSignature(child, namespaceMap));
    return `${own}(${children.join(',')})`;
  }

  /**
   * Resolves a persisted schema path, reporting how much had to be tolerated to get there.
   *
   * Where {@link navigateToField} answers "which field is at this path", this answers "can the
   * field this path was recorded for still be identified". The difference matters once the schema
   * has been edited: path segments for choice, sequence and abstract wrappers are positional, so
   * inserting a sibling wrapper renumbers them, and a renumbered path can still resolve — to a
   * different field.
   *
   * Tolerance is deliberately confined to wrapper segments. Wrappers are synthetic: they hold
   * candidate members in the schema tree and are filtered out of generated XPath entirely
   * (see {@link XPathService.toPathExpression}), so shifting one changes no data-model meaning.
   * An element segment that does not match is a real schema change — a renamed or removed element —
   * and is reported rather than guessed around, which would let an override drift onto an unrelated
   * field that happens to share a name.
   *
   * @param document - The document to resolve against
   * @param schemaPath - The persisted schema path
   * @param namespaceMap - Namespace prefix to URI mapping for element segment resolution
   * @param options - Identity evidence and whether the schema is known to have changed
   */
  static resolveField(
    document: IDocument,
    schemaPath: string,
    namespaceMap: Record<string, string>,
    options: ResolveFieldOptions = {},
  ): SchemaPathResolution {
    const { accept, strict } = options;
    const segments = SchemaPathService.parse(schemaPath);
    if (segments.length === 0) return { status: 'unresolved' };

    const exact = SchemaPathService.navigateSegments(document, segments, namespaceMap);
    const exactAccepted = !!exact && (!accept || accept(exact));
    // An unchanged schema cannot have moved the field out from under the path, so a match that
    // satisfies the identity check needs no second opinion — and asking for one would flag
    // long-standing documents that legitimately hold several identically shaped wrappers.
    if (exactAccepted && !strict) return { status: 'exact', field: exact! };

    const candidates = SchemaPathService.searchTolerantly(document, segments, namespaceMap, accept);
    if (candidates === TOO_MANY_CANDIDATES) return { status: 'exhausted' };
    if (candidates.length === 0) return { status: 'unresolved' };
    if (candidates.length > 1) return { status: 'ambiguous' };

    const field = candidates[0];
    if (field === exact && exactAccepted) return { status: 'exact', field };
    return { status: 'healed', field, healedPath: SchemaPathService.build(field, namespaceMap) };
  }

  /** Walks every segment strictly, as the path was written. */
  private static navigateSegments(
    document: IDocument,
    segments: SchemaPathSegment[],
    namespaceMap: Record<string, string>,
  ): IField | undefined {
    let current: IDocument | IField = document;
    for (const segment of segments) {
      const found = SchemaPathService.resolveSegment(current, segment, namespaceMap);
      if (!found) return undefined;
      current = found;
    }
    return 'parent' in current ? current : undefined;
  }

  /**
   * Walks the segments while allowing synthetic wrapper structure to differ from what the path
   * records, tracking every field still reachable.
   *
   * @returns Every surviving candidate, so the caller can tell a single confident match from an
   *   ambiguous one, or `TOO_MANY_CANDIDATES` when the search got too wide to answer either way
   */
  private static searchTolerantly(
    document: IDocument,
    segments: SchemaPathSegment[],
    namespaceMap: Record<string, string>,
    accept?: (field: IField) => boolean,
  ): IField[] | typeof TOO_MANY_CANDIDATES {
    let frontier: (IDocument | IField)[] = [document];
    let visited = 0;

    for (const [index, segment] of segments.entries()) {
      const isTerminal = index === segments.length - 1;
      const next = new Set<IDocument | IField>();
      for (const node of frontier) {
        if (++visited > SEARCH_VISIT_BUDGET) return TOO_MANY_CANDIDATES;
        for (const match of SchemaPathService.stepTolerantly(node, segment, namespaceMap, isTerminal)) {
          next.add(match);
        }
      }
      if (next.size === 0) return [];
      frontier = Array.from(next);
    }

    return frontier.filter((node): node is IField => 'parent' in node && (!accept || accept(node)));
  }

  /**
   * The set of nodes a single segment can legitimately lead to once wrapper drift is allowed.
   *
   * @param isTerminal - Whether this is the last segment, i.e. whether its matches are answers
   *   rather than places to continue from
   */
  private static stepTolerantly(
    node: IDocument | IField,
    segment: SchemaPathSegment,
    namespaceMap: Record<string, string>,
    isTerminal: boolean,
  ): (IDocument | IField)[] {
    const reachable = SchemaPathService.syntheticClosure(node);

    if (segment.kind === 'element') {
      // The element may now sit inside a wrapper the path predates, e.g. a sequence wrapper the
      // parser began emitting. Look for it through any depth of synthetic structure.
      const parsed = SchemaPathService.parseElementSegment(segment.segment);
      if (!parsed) return [];
      return reachable
        .map((parent) => SchemaPathService.matchElementChild(parent, parsed, namespaceMap))
        .filter((found): found is IField => !!found);
    }

    // The stored index is the unstable part — inserting a sibling wrapper renumbers it — so every
    // wrapper of the right kind is a candidate and the identity check decides between them.
    const sameKind = reachable.filter(
      (candidate): candidate is IField =>
        candidate !== node && 'wrapperKind' in candidate && candidate.wrapperKind === segment.kind,
    );
    // A wrapper that is gone from the schema makes the segment match nothing, and the rest of the
    // path has to continue from here. Not so for the last segment: there is no rest of the path,
    // and the wrapper being gone means the target itself is, so answering with its parent would
    // hand back a different field than the one the path addressed.
    return isTerminal ? sameKind : [...sameKind, node];
  }

  /** `node` and every field reachable from it by descending only through synthetic wrapper fields. */
  private static syntheticClosure(node: IDocument | IField): (IDocument | IField)[] {
    const closure: (IDocument | IField)[] = [node];
    // Breadth-first over a growing array: the iterator re-reads `length` each step, so wrappers
    // appended below are visited in turn and nesting of any depth is covered.
    for (const current of closure) {
      SchemaPathService.ensureChildrenResolved(current);
      for (const child of current.fields) {
        if (child.wrapperKind) closure.push(child);
      }
    }
    return closure;
  }

  /** Expands a named type fragment so the node's children are present before they are searched. */
  private static ensureChildrenResolved(parent: IDocument | IField): void {
    if ('parent' in parent && parent.namedTypeFragmentRefs.length > 0) {
      DocumentUtilService.resolveTypeFragment(parent);
    }
  }

  private static resolveSegment(
    parent: IDocument | IField,
    segment: SchemaPathSegment,
    namespaceMap: Record<string, string>,
  ): IField | undefined {
    if (segment.kind === 'element') {
      return SchemaPathService.findElementChild(parent, segment.segment, namespaceMap);
    }
    const getTestFlag = (f: IField) => f.wrapperKind === segment.kind;
    return SchemaPathService.findIndexedChild(parent, segment.index, getTestFlag);
  }

  private static findElementChild(
    parent: IDocument | IField,
    elementSegment: string,
    namespaceMap: Record<string, string>,
  ): IField | undefined {
    const segment = SchemaPathService.parseElementSegment(elementSegment);
    return segment && SchemaPathService.matchElementChild(parent, segment, namespaceMap);
  }

  /** Parses one element segment into the path segment it denotes. Costly enough to hoist out of loops. */
  private static parseElementSegment(elementSegment: string): PathSegment | undefined {
    const pathExpressions = XPathService.extractReferencedFieldPaths(`/${elementSegment}`);
    if (pathExpressions.length === 0 || pathExpressions[0].pathSegments.length === 0) return undefined;
    return pathExpressions[0].pathSegments[0];
  }

  private static matchElementChild(
    parent: IDocument | IField,
    segment: PathSegment,
    namespaceMap: Record<string, string>,
  ): IField | undefined {
    SchemaPathService.ensureChildrenResolved(parent);
    // `matchSegment` compares name, namespace and predicates but not attribute-ness, and an
    // element and an attribute of the same name legitimately coexist in `fields`. Without this an
    // `@id` override could be restored onto an element `id`, and on an unchanged schema holding
    // both the tolerant search would call a perfectly good path ambiguous.
    return parent.fields.find(
      (field) => field.isAttribute === segment.isAttribute && XPathService.matchSegment(namespaceMap, field, segment),
    );
  }

  private static findIndexedChild(
    parent: IDocument | IField,
    targetIndex: number,
    getTestFlag: (field: IField) => boolean | undefined,
  ): IField | undefined {
    SchemaPathService.ensureChildrenResolved(parent);

    let count = 0;
    for (const field of parent.fields) {
      if (getTestFlag(field)) {
        if (count === targetIndex) return field;
        count++;
      }
    }

    return undefined;
  }
}
