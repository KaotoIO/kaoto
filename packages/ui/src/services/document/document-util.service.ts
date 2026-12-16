import {
  DocumentDefinition,
  DocumentType,
  IDocument,
  IField,
  IOriginalFieldState,
  IParentType,
  ITypeFragment,
  PrimitiveDocument,
} from '../../models/datamapper';
import {
  IBaseOverride,
  IChoiceSelection,
  IFieldSubstitution,
  IFieldTypeOverride,
  IOverrideRestorationReport,
  OverrideKind,
  OverrideRestorationFailure,
  OverrideRestorationFailureReason,
  TaggedOverride,
} from '../../models/datamapper/metadata';
import { FieldOverrideVariant, IFieldSubstituteInfo, Types } from '../../models/datamapper/types';
import { QName } from '../../xml-schema-ts/QName';
import { SchemaPathService } from '../schema-path.service';

/**
 * Parses a type override string into the overriding type of a field.
 *
 * `namedTypeFragmentRefs` are the keys of the type's fragment in {@link IDocument.namedTypeFragments}. Each schema
 * format builds its own key, e.g. the XML Schema side scopes it by the declaring schema file, so callers treat the
 * keys as opaque. They are only read when `type` is {@link Types.Container}.
 */
export type ParseTypeOverrideFn = (
  typeString: string,
  namespaceMap: Record<string, string>,
  field: IField,
) => { type: Types; typeQName: QName; variant: FieldOverrideVariant; namedTypeFragmentRefs: string[] };

export type ResolveSubstituteFn = (
  document: IDocument,
  substitution: IFieldSubstitution,
  namespaceMap: Record<string, string>,
) => IFieldSubstituteInfo | undefined;

/**
 * Result of restoring one override. `changed` is false when the document already held the
 * recorded state, which is a successful restoration that happens to be a no-op. `field` and
 * `undo` let {@link DocumentUtilService.processOverrides} take the override back when a second
 * one resolves onto the same field.
 */
type RestoreOutcome =
  | { applied: true; changed: boolean; healedPath?: string; field?: IField; undo?: () => void }
  | { applied: false; reason: OverrideRestorationFailureReason };

/** An override already applied in this batch, enough to withdraw it if a rival turns up. */
interface ContestedEntry {
  tagged: TaggedOverride;
  /** The path the override was saved under, before a relocation rewrote it. */
  from: string;
  undo?: () => void;
}

/** The persisted overrides of one document, so a {@link DocumentDefinition} can be handed over as is. */
export type PersistedOverrides = Pick<
  DocumentDefinition,
  'fieldTypeOverrides' | 'choiceSelections' | 'fieldSubstitutions'
>;

/**
 * Leave a function out when the format, or the caller, has no overrides of that kind: any such
 * override that turns up is reported as not restored instead.
 */
interface ProcessOverridesOptions {
  /** Format-specific parser for type override strings. */
  parseTypeOverride?: ParseTypeOverrideFn;
  /** Format-specific resolver for substitute element info. */
  resolveSubstituteFn?: ResolveSubstituteFn;
  /**
   * Set when the schema is not known to be the one these overrides were resolved against. An
   * exact path match no longer proves identity then, so a match is only trusted when it is the
   * only one. See {@link SchemaPathService.resolveField} and {@link canTrustStoredPaths}.
   */
  strict?: boolean;
}

/**
 * The collection of utility functions shared among {@link DocumentService}, {@link XmlSchemaDocumentService}
 * and {@link JsonSchemaDocumentService} while avoiding circular dependency.
 *
 * @see DocumentService
 * @see XmlSchemaDocumentService
 * @see JsonSchemaDocumentService
 */
export class DocumentUtilService {
  /**
   * Returns the owner document for the given field or document.
   * If the argument is a field, its {@link IField.ownerDocument} is returned; otherwise the argument itself is returned.
   * @param docOrField - A field or document
   * @returns The owner document cast to the specified DocumentType
   */
  static getOwnerDocument<DocumentType extends IDocument>(docOrField: IParentType): DocumentType {
    return ('ownerDocument' in docOrField ? docOrField.ownerDocument : docOrField) as DocumentType;
  }

  /**
   * Resolves the currently selected member from a wrapper field.
   * Choice wrappers use positional selection ({@link IField.selectedMemberIndex}).
   * Abstract wrappers use name-based selection ({@link IField.selectedMemberQName})
   * because their candidate set is open-ended and must survive wrapper child rebuilds.
   */
  static getSelectedMember(field: IField): IField | undefined {
    if (field.wrapperKind === 'choice') {
      return field.selectedMemberIndex === undefined ? undefined : field.fields?.[field.selectedMemberIndex];
    }
    if (field.wrapperKind === 'abstract' && field.selectedMemberQName) {
      return field.fields?.find(
        (child) =>
          child.name === field.selectedMemberQName!.getLocalPart() &&
          child.namespaceURI === field.selectedMemberQName!.getNamespaceURI(),
      );
    }
    return undefined;
  }

  /**
   * Resolve type fragments from reference and populate into the document tree so that it could be expanded in the UI.
   *
   *  @TODO is it safe to change field type dynamically even on XML field? we might eventually need to readahead field type
   *  even for XML field just like JSON field does, see {@link JsonSchemaDocumentService.createJsonSchemaDocument}
   * @param field - The field to resolve type fragments for
   */
  static resolveTypeFragment(field: IField): IField {
    if (field.namedTypeFragmentRefs.length === 0) return field;
    field.originalField ??= DocumentUtilService.captureOriginalFieldState(field);
    const unresolvedRefs = field.adoptTypeFragments
      ? field.adoptTypeFragments(field.namedTypeFragmentRefs)
      : DocumentUtilService.adoptTypeFragments(field, field.namedTypeFragmentRefs);
    field.namedTypeFragmentRefs = unresolvedRefs;
    if (
      field.typeOverride === FieldOverrideVariant.NONE &&
      field.originalField.fields === undefined &&
      field.fields.length > 0
    ) {
      field.originalField.fields = [...field.fields];
      field.originalField.namedTypeFragmentRefs = unresolvedRefs;
    }
    return field;
  }

  static captureOriginalFieldState(field: IField): IOriginalFieldState {
    return {
      name: field.name,
      displayName: field.displayName,
      namespaceURI: field.namespaceURI,
      namespacePrefix: field.namespacePrefix,
      type: field.type,
      typeQName: field.typeQName,
      namedTypeFragmentRefs: [...field.namedTypeFragmentRefs],
      fields: field.fields.length > 0 ? [...field.fields] : undefined,
      isAbstractType: field.isAbstractType,
    };
  }

  /**
   * Adopts the type fragments that `refs` point to into the field, each once, for a field without its own
   * {@link IField.adoptTypeFragments}.
   * @returns the refs that have no fragment in the owner document
   */
  private static adoptTypeFragments(field: IField, refs: string[]): string[] {
    const doc = DocumentUtilService.getOwnerDocument(field);
    const unresolvedRefs: string[] = [];
    const visitedRefs = new Set<string>();
    for (const ref of refs) {
      // a fragment adopted before also adopted the fragments it refers to
      if (visitedRefs.has(ref)) continue;
      const fragment = doc.namedTypeFragments[ref];
      if (!fragment) {
        unresolvedRefs.push(ref);
        continue;
      }
      visitedRefs.add(ref);
      unresolvedRefs.push(...DocumentUtilService.adoptTypeFragment(field, fragment, visitedRefs));
    }
    return unresolvedRefs;
  }

  /**
   * Merges a {@link ITypeFragment} into a field, adopting its type, occurrence constraints, and child fields.
   * Recursively resolves and adopts any nested type fragment references from the owner document.
   * @param field - The field to adopt the fragment into
   * @param fragment - The type fragment whose properties and children will be merged into the field
   * @param visitedRefs - The references already adopted into the field, which are skipped to stop at cyclic references
   */
  static adoptTypeFragment(field: IField, fragment: ITypeFragment, visitedRefs: Set<string> = new Set()): string[] {
    const doc = DocumentUtilService.getOwnerDocument(field);
    const unresolved: string[] = [];
    if (fragment.type) field.type = fragment.type;
    if (fragment.minOccurs !== undefined) field.minOccurs = fragment.minOccurs;
    if (fragment.maxOccurs !== undefined) field.maxOccurs = fragment.maxOccurs;
    for (const f of fragment.fields) f.adopt(field);
    for (const childRef of fragment.namedTypeFragmentRefs) {
      if (visitedRefs.has(childRef)) continue;
      visitedRefs.add(childRef);
      const childFragment = doc.namedTypeFragments[childRef];
      if (!childFragment) {
        unresolved.push(childRef);
        continue;
      }
      unresolved.push(...DocumentUtilService.adoptTypeFragment(field, childFragment, visitedRefs));
    }
    return unresolved;
  }

  /**
   * Collects the type fragments that {@link resolveTypeFragment} would adopt into the field, including nested fragment
   * references, in the order it adopts them, without changing the field or the document. Use it to inspect a field's
   * schema content where resolving is not allowed, such as during render. Each reference is followed once, so repeated
   * and cyclic references are collected once.
   * @param field - The field whose type fragment references are followed
   * @returns The referenced fragments, and the references that have no fragment in {@link IDocument.namedTypeFragments}
   */
  static collectTypeFragments(field: IField): { fragments: ITypeFragment[]; unresolvedRefs: string[] } {
    const doc = DocumentUtilService.getOwnerDocument(field);
    const visited = new Set<string>();
    const fragments: ITypeFragment[] = [];
    const unresolvedRefs: string[] = [];
    const collect = (refs: string[]) => {
      for (const ref of refs) {
        if (visited.has(ref)) continue;
        visited.add(ref);
        const fragment = doc.namedTypeFragments[ref];
        if (!fragment) {
          unresolvedRefs.push(ref);
          continue;
        }
        fragments.push(fragment);
        collect(fragment.namedTypeFragmentRefs);
      }
    };
    collect(field.namedTypeFragmentRefs);
    return { fragments, unresolvedRefs };
  }

  /**
   * Builds the ancestor chain of a field, walking up through parent references to the document root.
   * @param field - The field to build the ancestor stack for
   * @param includeItself - If true, the field itself is prepended to the returned array
   * @returns Array of ancestor fields ordered from the field (or its parent) up to the document root
   */
  static getFieldStack(field: IField, includeItself: boolean = false): IField[] {
    if (field instanceof PrimitiveDocument) return [];
    const fieldStack: IField[] = [];
    if (includeItself) fieldStack.push(field);
    for (let next = field.parent; 'parent' in next && next !== next.parent; next = next.parent) {
      fieldStack.push(next);
    }
    return fieldStack;
  }

  /**
   * Performs an in-place mutation of a non-abstract field, overwriting its wire name, type,
   * namespace, and fragment refs with the substitute element's metadata.
   * Only used for non-abstract fields — abstract wrapper fields use `selectedMemberQName`
   * instead. See {@link processFieldSubstitution} for the branching logic.
   *
   * @param field - The field to apply the substitution to
   * @param info - The resolved substitute element info
   */
  static applySubstitutionToField(field: IField, info: IFieldSubstituteInfo): void {
    field.originalField ??= DocumentUtilService.captureOriginalFieldState(field);
    field.name = info.qname.getLocalPart()!;
    field.displayName = info.displayName;
    field.namespaceURI = info.qname.getNamespaceURI();
    field.namespacePrefix = info.qname.getPrefix();
    field.type = info.type;
    field.typeQName = info.typeQName;
    field.namedTypeFragmentRefs = [...info.namedTypeFragmentRefs];
    field.typeOverride = FieldOverrideVariant.SUBSTITUTION;
    field.isAbstractType = undefined;
    field.fields = [];

    if (info.type === Types.Container && field.namedTypeFragmentRefs.length > 0) {
      DocumentUtilService.resolveTypeFragment(field);
    }
  }

  /**
   * Applies a single field substitution to a document.
   *
   * Two distinct paths exist depending on the target field:
   * - **Abstract wrapper fields** (`wrapperKind='abstract'`): the wrapper already holds all concrete
   *   substitution candidates as children (populated by the parser). Applying a substitution
   *   finds the matching candidate by name and sets `selectedMemberQName` on the wrapper —
   *   the field tree is not mutated.
   * - **Non-abstract fields**: the field is directly mutated via {@link applySubstitutionToField},
   *   which replaces the field's name, type, namespace, and children with the substitute
   *   element's metadata.
   *
   * @param document - The document to apply the substitution to
   * @param substitution - The substitution metadata
   * @param namespaceMap - Namespace prefix to URI mapping for path resolution
   * @param resolveSubstituteFn - Format-specific function to resolve the substitute element info
   */
  static processFieldSubstitution(
    document: IDocument,
    substitution: IFieldSubstitution,
    namespaceMap: Record<string, string>,
    resolveSubstituteFn: ResolveSubstituteFn,
  ): void {
    DocumentUtilService.restoreFieldSubstitution(document, substitution, namespaceMap, resolveSubstituteFn, false);
  }

  /** Maps a resolution that produced no usable field onto the reason reported for it. */
  private static toFailureReason(status: 'ambiguous' | 'exhausted' | 'unresolved'): OverrideRestorationFailureReason {
    if (status === 'exhausted') return 'searchExhausted';
    return status;
  }

  /** Whether an abstract wrapper offers the substitute element as one of its candidates. */
  private static hasSubstitutionCandidate(wrapper: IField, info: IFieldSubstituteInfo): boolean {
    return wrapper.fields.some(
      (candidate) =>
        candidate.name === info.qname.getLocalPart() && candidate.namespaceURI === info.qname.getNamespaceURI(),
    );
  }

  /**
   * Restores a persisted substitution, reporting what stopped it rather than returning silently.
   *
   * For abstract wrappers the recorded substitute doubles as identity evidence: a wrapper that does
   * not offer it is not the wrapper the substitution was saved against, so a sibling that does can
   * be found instead when a schema edit renumbered the path.
   *
   * @param strict - Whether the schema is unproven against the one the substitution was persisted for
   * @see processFieldSubstitution for the two paths a substitution can take.
   */
  private static restoreFieldSubstitution(
    document: IDocument,
    substitution: IFieldSubstitution,
    namespaceMap: Record<string, string>,
    resolveSubstituteFn: ResolveSubstituteFn | undefined,
    strict: boolean,
  ): RestoreOutcome {
    // Resolved on demand and only once: a path that matches nothing must not cost a lookup, and
    // the identity check below runs per candidate.
    let info: IFieldSubstituteInfo | undefined;
    let infoResolved = false;
    const substituteInfo = () => {
      if (!infoResolved) {
        info = resolveSubstituteFn?.(document, substitution, namespaceMap);
        infoResolved = true;
      }
      return info;
    };

    const accept = (field: IField) => {
      if (field.wrapperKind !== 'abstract') return true;
      const resolved = substituteInfo();
      return !!resolved && DocumentUtilService.hasSubstitutionCandidate(field, resolved);
    };

    const resolution = SchemaPathService.resolveField(document, substitution.schemaPath, namespaceMap, {
      accept,
      strict,
    });
    if (resolution.status === 'unresolved') {
      // The identity check is only consulted once there is a candidate to check, so having
      // consulted it means a wrapper was found and turned down for not offering the recorded
      // substitute: a different thing to tell the user than "no such field".
      return { applied: false, reason: infoResolved ? 'unknownSubstitute' : 'unresolved' };
    }
    if (resolution.status !== 'exact' && resolution.status !== 'healed') {
      return { applied: false, reason: DocumentUtilService.toFailureReason(resolution.status) };
    }

    const field = resolution.field;
    const substitute = substituteInfo();
    if (!substitute) return { applied: false, reason: 'unknownSubstitute' };

    if (field.wrapperKind === 'abstract') {
      // `accept` let this wrapper through only because it offers the substitute.
      field.selectedMemberQName = substitute.qname;
    } else {
      DocumentUtilService.applySubstitutionToField(field, substitute);
    }

    if (resolution.status === 'healed') {
      substitution.schemaPath = resolution.healedPath;
      return { applied: true, changed: true, healedPath: resolution.healedPath };
    }
    return { applied: true, changed: true };
  }

  /**
   * Low level API to apply multiple field type overrides to a document.
   * UI component should use {@link FieldOverrideService.applyFieldTypeOverride()}.
   *
   * Routed through {@link processOverrides}, so the overrides are applied in the same depth order
   * the load path uses. Each override modifies both the field in the document tree and updates
   * the DocumentDefinition to keep them in sync. The restoration report is discarded; callers
   * that need to know what could not be restored should call {@link processOverrides} directly.
   *
   * @param document - The document to apply overrides to
   * @param overrides - Array of field type overrides to apply
   * @param namespaceMap - Namespace prefix to URI mapping for path resolution
   * @param parseTypeOverride - Function to parse type override strings
   *
   * @example
   * ```typescript
   * const overrides = [
   *   { schemaPath: '/ns0:ShipOrder/ns0:OrderPerson', type: 'xs:int', originalType: 'xs:string', variant: FieldOverrideVariant.FORCE },
   *   { schemaPath: '/ns0:ShipOrder/ShipTo/City', type: 'xs:boolean', originalType: 'xs:string', variant: FieldOverrideVariant.FORCE }
   * ];
   * DocumentUtilService.processTypeOverrides(
   *   document,
   *   overrides,
   *   namespaceMap,
   *   XmlSchemaTypesService.parseTypeOverride
   * );
   * ```
   *
   * @see processTypeOverride
   * @see removeTypeOverride
   */
  static processTypeOverrides(
    document: IDocument,
    overrides: IFieldTypeOverride[],
    namespaceMap: Record<string, string>,
    parseTypeOverride: ParseTypeOverrideFn,
  ): void {
    DocumentUtilService.processOverrides(document, { fieldTypeOverrides: overrides }, namespaceMap, {
      parseTypeOverride,
    });
  }

  /**
   * Low level API to apply a field type override to a document.
   * UI component should use {@link FieldOverrideService.applyFieldTypeOverride()}.
   *
   * Navigates to the specified field using schema path and changes its type. Also updates
   * the DocumentDefinition.fieldTypeOverrides to keep the definition in sync with
   * the live document. This ensures that when the document is recreated from the
   * definition, the override will be reapplied.
   *
   * @param document - The document to apply the override to
   * @param override - The field type override to apply
   * @param namespaceMap - Namespace prefix to URI mapping for path resolution
   * @param parseTypeOverride - Function to parse type override strings (format-specific)
   *
   * @example
   * ```typescript
   * const override: IFieldTypeOverride = {
   *   schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
   *   type: 'xs:int',
   *   originalType: 'xs:string',
   *   variant: FieldOverrideVariant.FORCE,
   * };
   * DocumentUtilService.processTypeOverride(
   *   document,
   *   override,
   *   namespaceMap,
   *   XmlSchemaTypesService.parseTypeOverride
   * );
   * // Field is now type xs:int and override is stored in document.definition.fieldTypeOverrides
   * ```
   *
   * @remarks
   * This method modifies both the runtime field structure and the DocumentDefinition:
   * 1. Runtime: Changes field.type, field.typeQName, field.typeOverride, clears field.fields
   * 2. Definition: Adds/updates override in document.definition.fieldTypeOverrides
   *
   * For retrieving type override candidates, use {@link FieldOverrideService.getSafeOverrideCandidates}
   * or {@link FieldOverrideService.getAllOverrideCandidates}.
   *
   * @see processTypeOverrides
   * @see removeTypeOverride
   * @see FieldOverrideService.getSafeOverrideCandidates
   * @see FieldOverrideService.getAllOverrideCandidates
   */
  static processTypeOverride(
    document: IDocument,
    override: IFieldTypeOverride,
    namespaceMap: Record<string, string>,
    parseTypeOverride: ParseTypeOverrideFn,
  ): boolean {
    return DocumentUtilService.restoreTypeOverride(document, override, namespaceMap, parseTypeOverride, false).applied;
  }

  /**
   * Restores a persisted type override, reporting what stopped it rather than returning silently.
   *
   * The swallowed parse failure the silent version had is the reason a type override recorded with
   * a namespace prefix the document no longer registers used to disappear without a word.
   *
   * No identity evidence is available here: `originalType` does not discriminate, because the field
   * a renumbered path lands on is typically declared with the same type as the one it was recorded
   * for. Verification therefore rests entirely on `strict`, which turns a lone match into a
   * requirement that nothing else matches too.
   *
   * @param strict - Whether the schema is unproven against the one the override was persisted for
   */
  private static restoreTypeOverride(
    document: IDocument,
    override: IFieldTypeOverride,
    namespaceMap: Record<string, string>,
    parseTypeOverride: ParseTypeOverrideFn | undefined,
    strict: boolean,
  ): RestoreOutcome {
    const resolution = SchemaPathService.resolveField(document, override.schemaPath, namespaceMap, { strict });
    if (resolution.status !== 'exact' && resolution.status !== 'healed') {
      return { applied: false, reason: DocumentUtilService.toFailureReason(resolution.status) };
    }
    if (!parseTypeOverride) return { applied: false, reason: 'unreadableType' };

    try {
      DocumentUtilService.applyTypeOverrideToField(resolution.field, override.type, namespaceMap, parseTypeOverride);
    } catch {
      return { applied: false, reason: 'unreadableType' };
    }

    document.definition.fieldTypeOverrides ??= [];
    const healedPath = resolution.status === 'healed' ? resolution.healedPath : undefined;
    DocumentUtilService.upsertOverrideRecord(document.definition.fieldTypeOverrides, override, healedPath);

    return {
      applied: true,
      changed: true,
      healedPath,
      field: resolution.field,
      undo: () => {
        DocumentUtilService.restoreOriginalField(resolution.field);
      },
    };
  }

  /**
   * Puts a record into the definition, replacing whichever record already addresses its field.
   *
   * A record restored from the definition is already an element of the list and keeps its slot.
   * That is asked before a relocation rewrites its path: looking it up by the new path instead
   * would find whichever other record happens to hold that path and overwrite that one.
   *
   * @param healedPath - The path the record is moved to, when the field was found elsewhere
   */
  private static upsertOverrideRecord<T extends IBaseOverride>(list: T[], item: T, healedPath?: string): void {
    const isAlreadyStored = list.includes(item);
    if (healedPath) item.schemaPath = healedPath;
    if (isAlreadyStored) return;

    const existingIndex = list.findIndex((entry) => entry.schemaPath === item.schemaPath);
    if (existingIndex >= 0) list[existingIndex] = item;
    else list.push(item);
  }

  /**
   * Low level API to remove a field type override from a document.
   * UI component should use {@link FieldOverrideService.revertFieldTypeOverride()}.
   *
   * Removes the override for the specified field path and restores the field to its
   * original type in the live document. Also updates the DocumentDefinition to keep
   * the definition in sync with the live document.
   *
   * This method is symmetric with {@link processTypeOverride}: both update the field
   * in the live document and keep the DocumentDefinition in sync.
   *
   * @param document - The document to remove the override from
   * @param schemaPath - Schema path string identifying the field (e.g., '/ns0:ShipOrder/ns0:OrderPerson')
   * @param namespaceMap - Namespace prefix to URI mapping for path resolution
   *
   * @example
   * ```typescript
   * // Remove the override and restore field to original type
   * DocumentUtilService.removeTypeOverride(
   *   document,
   *   '/ns0:ShipOrder/ns0:OrderPerson',
   *   namespaceMap
   * );
   * // Field is now restored to its original type without recreating the document
   * ```
   *
   * @remarks
   * This method modifies both the runtime field structure and the DocumentDefinition:
   * 1. Runtime: Restores field.type, field.typeQName, field.typeOverride, clears field.fields
   * 2. Definition: Removes override from document.definition.fieldTypeOverrides
   *
   * @see processTypeOverride
   * @see processTypeOverrides
   */
  static removeTypeOverride(document: IDocument, schemaPath: string, namespaceMap: Record<string, string>): boolean {
    if (!document.definition.fieldTypeOverrides) return false;

    if (!document.definition.fieldTypeOverrides.some((o) => o.schemaPath === schemaPath)) return false;

    const field = SchemaPathService.navigateToField(document, schemaPath, namespaceMap);
    if (field) {
      DocumentUtilService.restoreOriginalField(field);
    }

    document.definition.fieldTypeOverrides = document.definition.fieldTypeOverrides.filter(
      (o) => o.schemaPath !== schemaPath,
    );
    return true;
  }

  /**
   * Apply a type override to a specific field.
   *
   * Changes the field's type, typeQName, and typeOverride properties. Clears
   * existing child fields and sets up namedTypeFragmentRefs for Container types.
   *
   * @param field - The field to apply the override to
   * @param typeString - The type string to parse and apply
   * @param namespaceMap - Namespace prefix to URI mapping
   * @param parseTypeOverride - Function to parse type override strings
   */
  private static applyTypeOverrideToField(
    field: IField,
    typeString: string,
    namespaceMap: Record<string, string>,
    parseTypeOverride: ParseTypeOverrideFn,
  ): void {
    field.originalField ??= DocumentUtilService.captureOriginalFieldState(field);

    const { type, typeQName, variant, namedTypeFragmentRefs } = parseTypeOverride(typeString, namespaceMap, field);

    field.type = type;
    field.typeQName = typeQName;
    field.typeOverride = variant;
    field.isAbstractType = undefined;
    field.fields = [];
    field.clearDeclaredTypeState?.();

    if (type === Types.Container) {
      field.namedTypeFragmentRefs = [...namedTypeFragmentRefs];
      // Eagerly resolve type fragment so children are immediately available
      DocumentUtilService.resolveTypeFragment(field);
    } else {
      field.namedTypeFragmentRefs = [];
    }
  }

  /**
   * Restore a field to its original state before any override or substitution.
   *
   * Reverses a type override or element substitution by restoring the field's
   * name, namespace, type, and child fields to their captured original values.
   * The original `namedTypeFragmentRefs` are restored as well, so children that were
   * not captured are re-expanded from them by {@link resolveTypeFragment}.
   *
   * @param field - The field to restore
   */
  static restoreOriginalField(field: IField): void {
    const origType = field.originalField?.type ?? field.type;
    const origTypeQName = field.originalField?.typeQName ?? field.typeQName;
    const origRefs = field.originalField?.namedTypeFragmentRefs ?? field.namedTypeFragmentRefs;
    const origFields = field.originalField?.fields;

    field.type = origType;
    field.typeQName = origTypeQName;
    if (field.originalField) {
      field.name = field.originalField.name;
      field.displayName = field.originalField.displayName;
      field.namespaceURI = field.originalField.namespaceURI;
      field.namespacePrefix = field.originalField.namespacePrefix;
      field.isAbstractType = field.originalField.isAbstractType;
    }
    field.restoreDeclaredTypeState?.();
    field.typeOverride = FieldOverrideVariant.NONE;
    field.originalField = undefined;

    field.fields = origFields ?? [];
    field.namedTypeFragmentRefs = [...origRefs];
    for (const child of field.fields) {
      if (child.typeOverride !== FieldOverrideVariant.NONE) {
        DocumentUtilService.restoreOriginalField(child);
      }
    }
  }

  /**
   * Low level API to apply multiple choice selections to a document.
   * Routed through {@link processOverrides}, so the selections are applied in the same depth order
   * the load path uses. The restoration report is discarded; callers that need to know what could
   * not be restored should call {@link processOverrides} directly.
   *
   * @param document - The document to apply selections to
   * @param selections - Array of choice selections to apply
   * @param namespaceMap - Namespace prefix to URI mapping for path resolution
   *
   * @see processChoiceSelection
   * @see removeChoiceSelection
   */
  static processChoiceSelections(
    document: IDocument,
    selections: IChoiceSelection[],
    namespaceMap: Record<string, string>,
  ): void {
    DocumentUtilService.processOverrides(document, { choiceSelections: selections }, namespaceMap, {});
  }

  /**
   * Low level API to apply a single choice selection to a document and update its definition.
   * Navigates to the choice field using the schemaPath and sets its {@link IField.selectedMemberIndex}.
   * Also updates {@link DocumentDefinition.choiceSelections} to keep the definition in sync with the live document.
   *
   * @param document - The document to apply the selection to
   * @param selection - The choice selection containing the path and selected member index
   * @param namespaceMap - Namespace prefix to URI mapping for path resolution
   *
   * @see processChoiceSelections
   * @see removeChoiceSelection
   */
  static processChoiceSelection(
    document: IDocument,
    selection: IChoiceSelection,
    namespaceMap: Record<string, string>,
  ): boolean {
    const outcome = DocumentUtilService.restoreChoiceSelection(document, selection, namespaceMap, false);
    return outcome.applied && outcome.changed;
  }

  /**
   * Finds which member of `choiceField` a persisted selection refers to.
   *
   * With a recorded {@link IChoiceSelection.selectedMemberName} the index is only a hint: the
   * member is matched by descriptor, so a member that shifted within its own choice is still
   * found, and a choice that holds no such member is rejected outright rather than having an
   * unrelated member selected at the same index. Selections saved without a descriptor can only
   * be range-checked, which is the behaviour they have always had.
   *
   * @returns The member index, or `undefined` when this choice cannot be the recorded one
   */
  private static findChoiceMemberIndex(
    choiceField: IField,
    selection: IChoiceSelection,
    namespaceMap: Record<string, string>,
  ): number | undefined {
    const { selectedMemberIndex, selectedMemberName } = selection;
    const isInRange = selectedMemberIndex >= 0 && selectedMemberIndex < choiceField.fields.length;
    if (!selectedMemberName) return isInRange ? selectedMemberIndex : undefined;

    const matches = choiceField.fields.filter(
      (member) => SchemaPathService.describeMember(member, namespaceMap) === selectedMemberName,
    );
    if (matches.length === 0) return undefined;
    // The recorded index is the tiebreak when several members describe alike (two structurally
    // identical branches of one compositor) and the confirmation when only one does. Checking the
    // index first instead would accept whatever sits there, which is how a member that merely
    // shifted within its choice used to take the selection from the one the user chose.
    if (isInRange && matches.includes(choiceField.fields[selectedMemberIndex])) return selectedMemberIndex;
    return matches.length === 1 ? choiceField.fields.indexOf(matches[0]) : undefined;
  }

  /**
   * Restores a persisted choice selection, reporting what stopped it rather than returning silently.
   *
   * A path that no longer names a choice compositor is reported as `unresolved`. A compositor that
   * is still there but holds the recorded member neither there nor in any shifted sibling is
   * reported as `missingMember`, so the user is not told the field is gone while it is still on
   * the canvas.
   *
   * A selection is the one override kind whose path ends in a segment that carries no name, so
   * {@link IChoiceSelection.selectedMemberName} is the only thing that can identify its target.
   * Without it there is nothing to verify against, and searching anyway would answer "ambiguous"
   * for every document that merely has sibling compositors, refusing to restore correct
   * selections in the name of a check it cannot actually perform. Such a selection is therefore
   * restored only where the path still matches exactly, which is neither better nor worse than
   * before descriptors existed, and gains a descriptor the moment it is applied.
   *
   * @param strict - Whether the schema is unproven against the one the selection was persisted for
   */
  private static restoreChoiceSelection(
    document: IDocument,
    selection: IChoiceSelection,
    namespaceMap: Record<string, string>,
    strict: boolean,
  ): RestoreOutcome {
    const accept = (field: IField) =>
      field.wrapperKind === 'choice' &&
      DocumentUtilService.findChoiceMemberIndex(field, selection, namespaceMap) !== undefined;

    const isIdentifiable = !!selection.selectedMemberName;
    const resolution = SchemaPathService.resolveField(document, selection.schemaPath, namespaceMap, {
      accept,
      strict: strict && isIdentifiable,
    });
    if (resolution.status === 'unresolved' || (resolution.status === 'healed' && !isIdentifiable)) {
      const atPath = SchemaPathService.navigateToField(document, selection.schemaPath, namespaceMap);
      return { applied: false, reason: atPath?.wrapperKind === 'choice' ? 'missingMember' : 'unresolved' };
    }
    if (resolution.status !== 'exact' && resolution.status !== 'healed') {
      return { applied: false, reason: DocumentUtilService.toFailureReason(resolution.status) };
    }

    const choiceField = resolution.field;
    // Accepted by the resolution, so the member is there.
    const memberIndex = DocumentUtilService.findChoiceMemberIndex(choiceField, selection, namespaceMap)!;

    document.definition.choiceSelections ??= [];
    const healedPath = resolution.status === 'healed' ? resolution.healedPath : undefined;
    selection.selectedMemberIndex = memberIndex;
    // Recording what was applied gives a selection saved before descriptors existed the identity
    // it lacked. Only when the schema vouched for the match, though: on an unproven schema a
    // descriptor-less selection is applied by index alone, and writing a descriptor for whatever
    // that index happened to hit would promote a guess into the identity every later load trusts.
    if (!strict) {
      selection.selectedMemberName ??= SchemaPathService.describeMember(choiceField.fields[memberIndex], namespaceMap);
    }

    const previousIndex = choiceField.selectedMemberIndex;
    const undo = () => {
      choiceField.selectedMemberIndex = previousIndex;
    };
    if (previousIndex === memberIndex) {
      // The document already holds the recorded selection: restored, with nothing left to do but
      // to record where it now lives.
      if (healedPath) selection.schemaPath = healedPath;
      return { applied: true, changed: false, healedPath, field: choiceField, undo };
    }
    choiceField.selectedMemberIndex = memberIndex;
    DocumentUtilService.upsertOverrideRecord(document.definition.choiceSelections, selection, healedPath);
    return { applied: true, changed: true, healedPath, field: choiceField, undo };
  }

  /**
   * Low level API to remove a choice selection from a document and update its definition.
   * Navigates to the choice field and clears its {@link IField.selectedMemberIndex}.
   * Also removes the selection from {@link DocumentDefinition.choiceSelections}.
   *
   * @param document - The document to remove the selection from
   * @param schemaPath - The path string identifying the choice field (uses {@link IChoiceSelection.schemaPath} format)
   * @param namespaceMap - Namespace prefix to URI mapping for path resolution
   *
   * @see processChoiceSelection
   * @see processChoiceSelections
   */
  static removeChoiceSelection(document: IDocument, schemaPath: string, namespaceMap: Record<string, string>): boolean {
    if (!document.definition.choiceSelections) return false;

    const existingIndex = document.definition.choiceSelections.findIndex((s) => s.schemaPath === schemaPath);
    if (existingIndex < 0) return false;

    const choiceField = SchemaPathService.navigateToField(document, schemaPath, namespaceMap);
    if (choiceField?.wrapperKind === 'choice') {
      choiceField.selectedMemberIndex = undefined;
    }

    document.definition.choiceSelections = document.definition.choiceSelections.filter(
      (s) => s.schemaPath !== schemaPath,
    );
    return true;
  }

  /**
   * Unified depth-ordered initialization of substitutions, type overrides, and choice selections.
   *
   * Combines all three kinds, sorts by schema path depth (shallower first).
   * At the same depth the priority order is: substitution < typeOverride < choiceSelection.
   * This ordering ensures parent substitutions and overrides are applied before descendant
   * choice selections, preventing stale navigation when a substitution or type override collapses a subtree.
   *
   * @param document - The document to apply overrides and selections to
   * @param overrides - The persisted overrides to restore, by kind
   * @param namespaceMap - Namespace prefix to URI mapping for path resolution
   * @param options - Format-specific resolution functions, and whether stored paths are trusted
   * @returns What was left unapplied or applied at a new location on this document, for the caller to surface
   */
  static processOverrides(
    document: IDocument,
    overrides: PersistedOverrides,
    namespaceMap: Record<string, string>,
    options: ProcessOverridesOptions,
  ): IOverrideRestorationReport {
    const { fieldTypeOverrides = [], choiceSelections = [], fieldSubstitutions = [] } = overrides;
    const { parseTypeOverride, resolveSubstituteFn, strict = false } = options;

    const kindPriority: Record<OverrideKind, number> = {
      substitution: 0,
      typeOverride: 1,
      choiceSelection: 2,
    };
    const items: TaggedOverride[] = [
      ...fieldSubstitutions.map((override): TaggedOverride => ({ kind: 'substitution', override })),
      ...fieldTypeOverrides.map((override): TaggedOverride => ({ kind: 'typeOverride', override })),
      ...choiceSelections.map((override): TaggedOverride => ({ kind: 'choiceSelection', override })),
    ];

    items.sort((a, b) => {
      const depthA = a.override.schemaPath.split('/').filter(Boolean).length;
      const depthB = b.override.schemaPath.split('/').filter(Boolean).length;
      if (depthA !== depthB) return depthA - depthB;
      return kindPriority[a.kind] - kindPriority[b.kind];
    });

    const report: IOverrideRestorationReport = {
      documentType: document.documentType,
      documentId: document.documentId,
      failures: [],
      relocated: [],
    };
    /** Fields an override has already taken in this batch, for collision detection. */
    const applied = new Map<IField, ContestedEntry>();
    for (const tagged of items) {
      // Captured before restoring: a relocated override rewrites its own path in place.
      const from = tagged.override.schemaPath;
      // An entry that failed last time forgoes the trust a matching fingerprint would grant it,
      // without costing its neighbours theirs.
      const itemStrict = strict || !!tagged.override.unverified;
      let outcome: RestoreOutcome;
      if (tagged.kind === 'substitution') {
        outcome = DocumentUtilService.restoreFieldSubstitution(
          document,
          tagged.override,
          namespaceMap,
          resolveSubstituteFn,
          itemStrict,
        );
      } else if (tagged.kind === 'typeOverride') {
        outcome = DocumentUtilService.restoreTypeOverride(
          document,
          tagged.override,
          namespaceMap,
          parseTypeOverride,
          itemStrict,
        );
      } else {
        outcome = DocumentUtilService.restoreChoiceSelection(document, tagged.override, namespaceMap, itemStrict);
      }

      // Two overrides on one field means at least one was recorded for a field the schema no
      // longer tells apart, and nothing says which. Letting the first stand would make the outcome
      // depend on array order, so both are taken back and both are reported.
      const rival = outcome.applied && outcome.field ? applied.get(outcome.field) : undefined;
      if (rival && outcome.applied && outcome.field) {
        outcome.undo?.();
        tagged.override.schemaPath = from;
        applied.delete(outcome.field);
        DocumentUtilService.markContested(report, rival);
        outcome = { applied: false, reason: 'conflict' };
      } else if (outcome.applied && outcome.field) {
        applied.set(outcome.field, { tagged, from, undo: outcome.undo });
      }

      // The mark rides on the entry so the next load knows which paths nothing has vouched for.
      if (outcome.applied) delete tagged.override.unverified;
      else tagged.override.unverified = true;

      if (!outcome.applied) {
        report.failures.push({ ...tagged, reason: outcome.reason });
      } else if (outcome.healedPath) {
        report.relocated.push({ ...tagged, from });
      }
    }
    return report;
  }

  /** Withdraws an override already reported as restored, once a rival claimed the same field. */
  private static markContested(report: IOverrideRestorationReport, entry: ContestedEntry): void {
    entry.undo?.();
    const { tagged, from } = entry;
    tagged.override.schemaPath = from;
    tagged.override.unverified = true;
    report.relocated = report.relocated.filter((relocated) => relocated.override !== tagged.override);
    report.failures.push({ ...tagged, reason: 'conflict' });
  }

  /**
   * Removes overrides that could not be restored from the document's definition, so they are no
   * longer persisted. The document tree is left alone: an override that was not restored never
   * changed it.
   *
   * Entries are matched by identity, neither by path nor by content. Reapplying a setting on the
   * same field replaces the recorded entry with a new object, and that one stays, even when it is
   * equal to the old one and now restores fine.
   *
   * @param document - The document whose definition holds the entries
   * @param failures - The failures reported by {@link processOverrides} for this document
   */
  static discardUnrestoredOverrides(document: IDocument, failures: OverrideRestorationFailure[]): void {
    const isDiscarded = (kind: OverrideKind, entry: IBaseOverride) =>
      failures.some((failure) => DocumentUtilService.isSameEntry(failure, kind, entry));

    const { definition } = document;
    if (definition.fieldTypeOverrides) {
      definition.fieldTypeOverrides = definition.fieldTypeOverrides.filter((o) => !isDiscarded('typeOverride', o));
    }
    if (definition.choiceSelections) {
      definition.choiceSelections = definition.choiceSelections.filter((s) => !isDiscarded('choiceSelection', s));
    }
    if (definition.fieldSubstitutions) {
      definition.fieldSubstitutions = definition.fieldSubstitutions.filter((s) => !isDiscarded('substitution', s));
    }
  }

  /**
   * Brings the reports of one document up to date with its definition as just saved. A failure is
   * kept only while the definition still holds its entry, and relocations are dropped: saving
   * recorded their new paths. A report left with nothing is dropped. Reports of other documents
   * are returned unchanged.
   *
   * @param reports - The reports currently shown
   * @param documentType - The type of the document whose definition was saved
   * @param documentId - The id of the document whose definition was saved
   * @param definition - The document's definition as saved
   */
  static reconcileWithSavedDefinition(
    reports: IOverrideRestorationReport[],
    documentType: DocumentType,
    documentId: string,
    definition: PersistedOverrides,
  ): IOverrideRestorationReport[] {
    const persisted: Record<OverrideKind, IBaseOverride[]> = {
      typeOverride: definition.fieldTypeOverrides ?? [],
      choiceSelection: definition.choiceSelections ?? [],
      substitution: definition.fieldSubstitutions ?? [],
    };
    return reports.flatMap((report) => {
      if (report.documentType !== documentType || report.documentId !== documentId) return [report];
      const failures = report.failures.filter((failure) =>
        persisted[failure.kind].some((entry) => DocumentUtilService.isSameEntry(failure, failure.kind, entry)),
      );
      if (failures.length === report.failures.length && report.relocated.length === 0) return [report];
      return failures.length > 0 ? [{ ...report, failures, relocated: [] }] : [];
    });
  }

  /** Whether a persisted entry is the very one a failure was reported for, not a later equal one. */
  private static isSameEntry(failure: OverrideRestorationFailure, kind: OverrideKind, entry: IBaseOverride): boolean {
    return failure.kind === kind && failure.override === entry;
  }

  /**
   * Removes all field type overrides and choice selections whose schema path starts with
   * `schemaPath + "/"` (i.e. strict descendants of the given path).
   * The entry at `schemaPath` itself is preserved.
   *
   * Call this after applying a type override or changing a choice selection to invalidate
   * stale descendant overrides and selections whose ancestor has changed.
   *
   * @param document - The document whose definition will be pruned
   * @param schemaPath - The schema path of the changed field; all descendants will be removed
   */
  static invalidateDescendants(document: IDocument, schemaPath: string): void {
    const prefix = schemaPath + '/';
    if (document.definition.fieldTypeOverrides) {
      document.definition.fieldTypeOverrides = document.definition.fieldTypeOverrides.filter(
        (o) => !o.schemaPath.startsWith(prefix),
      );
    }
    if (document.definition.choiceSelections) {
      document.definition.choiceSelections = document.definition.choiceSelections.filter(
        (s) => !s.schemaPath.startsWith(prefix),
      );
    }
    if (document.definition.fieldSubstitutions) {
      document.definition.fieldSubstitutions = document.definition.fieldSubstitutions.filter(
        (s) => !s.schemaPath.startsWith(prefix),
      );
    }
  }
}
