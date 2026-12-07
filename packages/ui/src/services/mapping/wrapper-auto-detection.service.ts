import { IDocument, IField, IParentType, PrimitiveDocument } from '../../models/datamapper/document';
import { Occurrence } from '../../models/datamapper/field-cardinality';
import {
  CopyOfSelector,
  FieldItem,
  IfItem,
  MappingItem,
  MappingParentType,
  MappingTree,
  OtherwiseItem,
  ValueOfSelector,
  WhenItem,
} from '../../models/datamapper/mapping';
import { IChoiceSelection, IFieldSubstitution } from '../../models/datamapper/metadata';
import { FieldOverrideVariant } from '../../models/datamapper/types';
import { PathExpression } from '../../models/datamapper/xpath';
import { QName } from '../../xml-schema-ts/QName';
import { DocumentService } from '../document/document.service';
import { DocumentUtilService } from '../document/document-util.service';
import { XmlSchemaDocument } from '../document/xml-schema/xml-schema-document.model';
import { ensureNamespaceRegistered, formatWithPrefix } from '../namespace-util';
import { SchemaPathService } from '../schema-path.service';
import { XPathService } from '../xpath/xpath.service';
import { CopyOfPlacementService } from './copy-of-placement.service';

/**
 * Derives and repairs target-side wrapper state from the mapping tree: abstract substitutions,
 * non-abstract substitutions, and xs:choice selections inferred from XSLT content when loading
 * without `.kaoto` metadata, plus the target-side shape rules of the optional `xsl:if` guards.
 *
 * Wrapper-selection detection runs after XSLT deserialization, before visualization. The guard
 * rules only inspect shape and store nothing on the model: whether a guard is shown see-through is
 * decided by the target tree once per structural snapshot ({@link TargetRenderService}).
 *
 * Three conditions must all hold for wrapper auto-detection:
 * 1. The wrapper (or field for non-abstract substitution) is not a collection
 * 2. Element uniquely identifies the target (not ambiguous across branches)
 * 3. No conditional instruction wrapping (`xsl:if`, `xsl:choose`)
 */
export class WrapperAutoDetectionService {
  static autoDetectWrapperSelections(
    mappingTree: MappingTree,
    targetDocument: IDocument,
    namespaceMap: Record<string, string>,
  ): void {
    if (!(targetDocument instanceof XmlSchemaDocument)) return;

    const processedWrappers = new Set<IField>();
    WrapperAutoDetectionService.walkMappingTree(mappingTree, targetDocument, namespaceMap, processedWrappers);
    WrapperAutoDetectionService.markEmptyFieldItems(mappingTree);
  }

  private static walkMappingTree(
    parent: MappingParentType,
    targetDocument: IDocument,
    namespaceMap: Record<string, string>,
    processedWrappers: Set<IField>,
  ): void {
    for (const child of parent.children) {
      if (child instanceof FieldItem) {
        WrapperAutoDetectionService.processIdentifyingField(
          child.field,
          child,
          targetDocument,
          namespaceMap,
          processedWrappers,
        );
        WrapperAutoDetectionService.tryPersistNonAbstractSubstitution(child, targetDocument, namespaceMap);
      } else if (child instanceof CopyOfSelector) {
        const field = CopyOfPlacementService.getInlineField(child);
        if (field) {
          WrapperAutoDetectionService.processIdentifyingField(
            field,
            child,
            targetDocument,
            namespaceMap,
            processedWrappers,
          );
        }
      }
      WrapperAutoDetectionService.walkMappingTree(child, targetDocument, namespaceMap, processedWrappers);
    }
  }

  private static processIdentifyingField(
    startField: IField,
    mappingItem: FieldItem | CopyOfSelector,
    targetDocument: IDocument,
    namespaceMap: Record<string, string>,
    processedWrappers: Set<IField>,
  ): void {
    let identifyingField: IField = startField;
    let current: IParentType = identifyingField.parent;

    while ('wrapperKind' in current && current.wrapperKind) {
      if (!processedWrappers.has(current)) {
        let selected = false;
        if (current.wrapperKind === 'abstract') {
          selected = WrapperAutoDetectionService.tryAutoDetectAbstractSelection(
            current,
            identifyingField,
            mappingItem,
            targetDocument,
            namespaceMap,
          );
        } else if (current.wrapperKind === 'choice') {
          selected = WrapperAutoDetectionService.tryAutoDetectChoiceSelection(
            current,
            identifyingField,
            mappingItem,
            targetDocument,
            namespaceMap,
          );
        }
        // Mark processed only once a selection is actually accepted. A rejected candidate (e.g. one
        // inside a conditional wrapper) must not block a later, eligible candidate for the same member.
        if (selected) processedWrappers.add(current);
      }
      identifyingField = current;
      current = current.parent;
    }
  }

  private static tryAutoDetectAbstractSelection(
    wrapperField: IField,
    candidateField: IField,
    mappingItem: FieldItem | CopyOfSelector,
    targetDocument: IDocument,
    namespaceMap: Record<string, string>,
  ): boolean {
    if (wrapperField.selectedMemberQName) return false;
    if (Occurrence.isCollection(wrapperField)) return false;
    if (!WrapperAutoDetectionService.isUniqueInWrapper(candidateField, wrapperField)) return false;
    if (WrapperAutoDetectionService.hasConditionalWrapper(mappingItem)) return false;
    if (WrapperAutoDetectionService.hasExistingSubstitutionMetadata(wrapperField, targetDocument, namespaceMap))
      return false;

    wrapperField.selectedMemberQName = new QName(candidateField.namespaceURI, candidateField.name);
    if (mappingItem instanceof FieldItem) mappingItem.isUserCreated = true;

    ensureNamespaceRegistered(candidateField.namespaceURI, namespaceMap, candidateField.namespacePrefix ?? undefined);
    ensureNamespaceRegistered(wrapperField.namespaceURI, namespaceMap, wrapperField.namespacePrefix ?? undefined);

    const schemaPath = SchemaPathService.build(wrapperField, namespaceMap);
    const entry: IFieldSubstitution = {
      schemaPath,
      name: formatWithPrefix(candidateField.namespaceURI, candidateField.name, namespaceMap),
      originalName: formatWithPrefix(wrapperField.namespaceURI, wrapperField.name, namespaceMap),
    };
    targetDocument.definition.fieldSubstitutions ??= [];
    targetDocument.definition.fieldSubstitutions.push(entry);
    return true;
  }

  private static tryAutoDetectChoiceSelection(
    wrapperField: IField,
    memberField: IField,
    mappingItem: FieldItem | CopyOfSelector,
    targetDocument: IDocument,
    namespaceMap: Record<string, string>,
  ): boolean {
    if (wrapperField.selectedMemberIndex !== undefined) return false;
    if (Occurrence.isCollection(wrapperField)) return false;
    if (!WrapperAutoDetectionService.isUniqueInWrapper(memberField, wrapperField)) return false;
    if (WrapperAutoDetectionService.hasConditionalWrapper(mappingItem)) return false;
    if (WrapperAutoDetectionService.hasExistingChoiceMetadata(wrapperField, targetDocument, namespaceMap)) return false;

    const memberIndex = wrapperField.fields.indexOf(memberField);
    if (memberIndex < 0) return false;

    wrapperField.selectedMemberIndex = memberIndex;
    if (mappingItem instanceof FieldItem) mappingItem.isUserCreated = true;

    const schemaPath = SchemaPathService.build(wrapperField, namespaceMap);
    const entry: IChoiceSelection = {
      schemaPath,
      selectedMemberIndex: memberIndex,
      selectedMemberName: SchemaPathService.describeMember(memberField, namespaceMap),
    };
    targetDocument.definition.choiceSelections ??= [];
    targetDocument.definition.choiceSelections.push(entry);
    return true;
  }

  /**
   * Detects non-abstract fields that were auto-substituted during deserialization (Phase A)
   * but lack a corresponding `IFieldSubstitution` entry in the definition. Persists the entry
   * if the auto-detection conditions are met.
   */
  private static tryPersistNonAbstractSubstitution(
    fieldItem: FieldItem,
    targetDocument: IDocument,
    namespaceMap: Record<string, string>,
  ): void {
    const field = fieldItem.field;
    if (field.typeOverride !== FieldOverrideVariant.SUBSTITUTION) return;
    if (!field.originalField) return;
    if (Occurrence.isCollection(field)) return;
    if (WrapperAutoDetectionService.hasConditionalWrapper(fieldItem)) return;

    ensureNamespaceRegistered(field.namespaceURI, namespaceMap, field.namespacePrefix ?? undefined);
    ensureNamespaceRegistered(
      field.originalField.namespaceURI,
      namespaceMap,
      field.originalField.namespacePrefix ?? undefined,
    );

    const schemaPath = SchemaPathService.buildOriginal(field, namespaceMap);

    const existing = targetDocument.definition.fieldSubstitutions?.find((s) => s.schemaPath === schemaPath);
    if (existing) return;

    const entry: IFieldSubstitution = {
      schemaPath,
      name: formatWithPrefix(field.namespaceURI, field.name, namespaceMap),
      originalName: formatWithPrefix(field.originalField.namespaceURI, field.originalField.name, namespaceMap),
    };
    targetDocument.definition.fieldSubstitutions ??= [];
    targetDocument.definition.fieldSubstitutions.push(entry);
  }

  static hasConditionalWrapper(mappingItem: MappingItem): boolean {
    let current: MappingParentType = mappingItem.parent;
    while (current instanceof MappingItem) {
      if (current instanceof IfItem || current instanceof WhenItem || current instanceof OtherwiseItem) {
        return true;
      }
      current = current.parent;
    }
    return false;
  }

  static isUniqueInWrapper(identifyingField: IField, wrapperField: IField): boolean {
    let count = 0;
    for (const member of wrapperField.fields) {
      if (member.name === identifyingField.name && member.namespaceURI === identifyingField.namespaceURI) {
        count++;
      }
    }
    return count === 1;
  }

  private static hasExistingSubstitutionMetadata(
    wrapperField: IField,
    targetDocument: IDocument,
    namespaceMap: Record<string, string>,
  ): boolean {
    if (!targetDocument.definition.fieldSubstitutions?.length) return false;
    const schemaPath = SchemaPathService.build(wrapperField, namespaceMap);
    return targetDocument.definition.fieldSubstitutions.some((s) => s.schemaPath === schemaPath);
  }

  private static hasExistingChoiceMetadata(
    wrapperField: IField,
    targetDocument: IDocument,
    namespaceMap: Record<string, string>,
  ): boolean {
    if (!targetDocument.definition.choiceSelections?.length) return false;
    const schemaPath = SchemaPathService.build(wrapperField, namespaceMap);
    return targetDocument.definition.choiceSelections.some((s) => s.schemaPath === schemaPath);
  }

  private static markEmptyFieldItems(parent: MappingParentType): void {
    for (const child of parent.children) {
      if (child instanceof FieldItem && child.children.length === 0) {
        child.isUserCreated = true;
      }
      WrapperAutoDetectionService.markEmptyFieldItems(child);
    }
  }

  /**
   * Creation-side counterpart to {@link matchSimpleOptionalGuard}: whether a just-mapped
   * optional-to-optional field gets an `xsl:if` guard, so that what gets created is what the target
   * tree can recognise again.
   *
   * The source is judged by the path the guard's test gets, relative to the field's context
   * ({@link isOptionalSourcePath}): an optional field under a repeating source parent is an optional
   * source within a `for-each` over that parent, and a collection anywhere else.
   *
   * A field mapped by a single selector is only guarded when that selector is a bare path. Because
   * `XPathService.addSource` appends, a field that already carried a mapping reads as `"A, B"` here
   * and is not guarded — the guard's test would otherwise gate output it does not own. A freshly
   * filled empty selector, by contrast, holds just the new path and is guarded as usual.
   *
   * `hadExistingContent` only arbitrates the recursive-container case, which has no single selector
   * to inspect; callers must sample it before applying the mapping, since afterwards there is no way
   * to tell new children from pre-existing ones. Whether the guard is then shown see-through is not
   * decided here: the target tree decides it per structural snapshot ({@link TargetRenderService}).
   * @param fieldItem - the just-mapped target field item
   * @param sourceField - the source that was mapped onto it
   * @param hadExistingContent - whether the field already carried mapping content beforehand
   * @returns `true` to wrap the field in an `xsl:if` guard
   */
  static shouldWrapWithOptionalGuard(
    fieldItem: FieldItem | CopyOfSelector,
    sourceField: PrimitiveDocument | IField,
    hadExistingContent: boolean,
  ): boolean {
    if (fieldItem instanceof CopyOfSelector) {
      if (hadExistingContent) return false;
      const sourcePath = XPathService.toPathExpression(
        fieldItem.mappingTree.namespaceMap,
        sourceField,
        fieldItem.parent.contextPath,
      );
      return (
        !!WrapperAutoDetectionService.getHiddenGuardSelector(fieldItem) &&
        WrapperAutoDetectionService.isOptionalSourcePath(sourceField, sourcePath)
      );
    }
    if (fieldItem.parent instanceof IfItem || !WrapperAutoDetectionService.isOptionalTarget(fieldItem.field)) {
      return false;
    }
    const sourcePath = XPathService.toPathExpression(
      fieldItem.mappingTree.namespaceMap,
      sourceField,
      fieldItem.parent.contextPath,
    );
    if (!WrapperAutoDetectionService.isOptionalSourcePath(sourceField, sourcePath)) return false;
    if (fieldItem.children.length === 0) return false;

    if (fieldItem.soleSelector) {
      return !!WrapperAutoDetectionService.getHiddenGuardSelector(fieldItem);
    }
    return !hadExistingContent;
  }

  /**
   * The target-side half of "can this field carry a see-through guard": not already under an
   * `IfItem`, optional on the target, and mapped by a single selector whose source path is simple —
   * the shape {@link matchSimpleOptionalGuard} recognises once the guard is in place. A bare
   * {@link CopyOfSelector} stands for the field it is 1-to-1 with and is its own selector.
   * Shared by {@link shouldWrapWithOptionalGuard} (drag-and-drop) and the "Add optional guard" menu
   * action ({@link TargetRenderService.canAddOptionalGuard}), which
   * `MappingActionService.addOptionalGuard` re-checks before wrapping.
   * @param item - the target field item, or copy-of drawn on a field row, to inspect
   * @returns the selector whose `sourcePath` becomes the guard's `test`, or `undefined`
   */
  static getHiddenGuardSelector(item: FieldItem | CopyOfSelector): ValueOfSelector | CopyOfSelector | undefined {
    if (item.parent instanceof IfItem) return undefined;
    if (item instanceof CopyOfSelector) {
      const field = CopyOfPlacementService.getInlineField(item);
      const isOptional = field !== undefined && WrapperAutoDetectionService.isOptionalTarget(field);
      return isOptional && XPathService.isSimplePath(item.sourcePath) ? item : undefined;
    }
    if (!WrapperAutoDetectionService.isOptionalTarget(item.field)) return undefined;
    const selector = item.soleSelector;
    return selector && XPathService.isSimplePath(selector.sourcePath) ? selector : undefined;
  }

  /**
   * The single "is this source optional" rule, shared by drag-and-drop creation
   * ({@link shouldWrapWithOptionalGuard}) and the target tree's see-through rule
   * ({@link TargetRenderService.isOptionalSourceSelector}), so the two cannot drift apart on what
   * counts as an optional source.
   *
   * A source is optional when its path selects at most one node in its context and that node may be
   * absent from its parent element: the field the path ends on has a source-side minimum
   * (`FieldCardinality.getMinOccurs(true)`, the effective minimum) of 0 (its own
   * `minOccurs`, or that of a wrapper above it, or a choice or substitution group with two or more
   * alternatives; see {@link DocumentService.getCardinality}), and no step the path evaluates repeats
   * ({@link DocumentService.isCollectionField}). A relative path evaluates only its own steps, from
   * the context node; leading `..` steps climb to ancestors, which are single. An absolute path
   * evaluates every step from the document root. So inside a `for-each` over `Item`, `Note` selects
   * the current item's note and is optional, while `$cart/Cart/Item/Note` selects the notes of all
   * items and is not. A path that selects the context node or one of its ancestors always finds it,
   * and a path that climbs with `..` after a child step is not analysed; neither is optional. Nor is a path
   * through a wildcard, which selects several nodes.
   *
   * A schemaless document root has no real occurrence semantics despite `minOccurs` defaulting to 0,
   * so it is never treated as optional.
   * @param sourceField - the source field `path` ends on
   * @param path - the source path; a relative one is relative to the context it is evaluated in
   */
  static isOptionalSourcePath(sourceField: PrimitiveDocument | IField, path: PathExpression): boolean {
    if (sourceField instanceof PrimitiveDocument) return false;
    if (DocumentService.getCardinality(sourceField).getMinOccurs(true) !== 0) return false;
    if (XPathService.toAbsolutePath(path).pathSegments.some((segment) => segment.isWildcard)) return false;
    const evaluatedStepCount = WrapperAutoDetectionService.countEvaluatedSteps(path);
    return !!evaluatedStepCount && !WrapperAutoDetectionService.hasRepeatingStep(sourceField, evaluatedStepCount);
  }

  private static countEvaluatedSteps(path: PathExpression): number | undefined {
    const segments = path.pathSegments;
    if (!path.isRelative) return segments.length;
    const firstChildStep = segments.findIndex((segment) => segment.name !== '..');
    if (firstChildStep === -1) return 0;
    const childSteps = segments.slice(firstChildStep);
    return childSteps.some((segment) => segment.name === '..') ? undefined : childSteps.length;
  }

  private static hasRepeatingStep(sourceField: IField, stepCount: number): boolean {
    let remainingSteps = stepCount;
    for (const field of DocumentUtilService.getFieldStack(sourceField, true)) {
      if (!field.wrapperKind) {
        if (remainingSteps === 0) return false;
        remainingSteps--;
      }
      if (DocumentService.isCollectionField(field)) return true;
    }
    return false;
  }

  /**
   * Whether the target field may be left out of its parent element: its target-side minimum
   * (`FieldCardinality.getMinOccurs(false)`, the `targetMinOccurs`) is 0, which includes an own
   * `minOccurs` of 0 and a `minOccurs` of 0 on a wrapper above it.
   */
  private static isOptionalTarget(field: IField): boolean {
    return DocumentService.getCardinality(field).getMinOccurs(false) === 0;
  }

  /**
   * Pure predicate (no mutation). Checks whether `ifItem` and its content form the "simple
   * optional guard" shape:
   * - exactly one `FieldItem` child, whose target field is optional (`targetMinOccurs` 0)
   * - `test` is a simple path (no operators, functions, or predicates)
   * - that `FieldItem` has exactly one `ValueOfSelector`/`CopyOfSelector` child (not
   *   recursive `FieldItem` children)
   * - the selector's source path matches `test` (a copy-of's trailing `/node()`
   *   is stripped before comparing)
   *
   * This is the target-side, structural half of the see-through rule only: it does not resolve the
   * source field the test refers to. {@link TargetRenderService.computeSeeThroughField} adds that
   * check, so that an `xsl:if` whose source is required is never see-through.
   * @param ifItem - the `IfItem` to test
   * @param test - the test to check the shape against; defaults to the `IfItem`'s own expression,
   *   and lets a caller ask about a candidate test without writing it to the model
   * @returns the matched inner `FieldItem` or bare `CopyOfSelector`, or `undefined`
   */
  static matchSimpleOptionalGuard(
    ifItem: IfItem,
    test: string = ifItem.expression,
  ): FieldItem | CopyOfSelector | undefined {
    if (ifItem.children.length !== 1) return undefined;
    const guarded = ifItem.children[0];
    if (guarded instanceof CopyOfSelector) {
      const field = CopyOfPlacementService.getInlineField(guarded);
      if (field === undefined || !WrapperAutoDetectionService.isOptionalTarget(field)) return undefined;
      if (guarded.sourcePath !== test) return undefined;
      return XPathService.isSimplePath(test) ? guarded : undefined;
    }
    if (!(guarded instanceof FieldItem)) return undefined;
    const fieldItem = guarded;
    if (!WrapperAutoDetectionService.isOptionalTarget(fieldItem.field)) return undefined;

    const selector = fieldItem.soleSelector;
    if (!selector) return undefined;
    if (selector.sourcePath !== test) return undefined;

    // Parsing is the expensive part and XPathService.parse is not memoized, so it is gated behind
    // the cheap structural checks above — this predicate runs for every `if` at each snapshot and
    // decision check.
    return XPathService.isSimplePath(test) ? fieldItem : undefined;
  }
}
