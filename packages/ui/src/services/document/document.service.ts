import {
  BODY_DOCUMENT_ID,
  CreateDocumentResult,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentInitializationModel,
  DocumentType,
  FieldCardinality,
  IDocument,
  IField,
  IParentType,
  Occurrence,
  PathSegment,
  PrimitiveDocument,
  RootElementOption,
  Types,
} from '../../models/datamapper';
import { ReportMessage } from '../../models/datamapper/schema';
import { NS_XML, STANDARD_NAMESPACE_MAP } from '../../models/datamapper/standard-namespaces';
import { PathExpression } from '../../models/datamapper/xpath';
import { IMetadataApi } from '../../providers';
import { MaxOccursType } from '../../xml-schema-ts/constants';
import { XPathService } from '../xpath/xpath.service';
import { DocumentUtilService } from './document-util.service';
import { JsonSchemaDocumentService } from './json-schema/json-schema-document.service';
import { XmlSchemaDocument } from './xml-schema/xml-schema-document.model';
import { XmlSchemaDocumentService } from './xml-schema/xml-schema-document.service';

/**
 * A warning raised while rebuilding one of the initial documents, together with the document it
 * belongs to. Source and target built from one schema word their warnings identically, so without
 * the owner the user cannot tell which document needs its configuration reapplied.
 */
export interface DocumentLoadWarning extends ReportMessage {
  documentType: DocumentType;
  documentId: string;
}

interface InitialDocumentsSet {
  sourceBodyDocument?: IDocument;
  sourceParameterMap: Map<string, IDocument>;
  targetBodyDocument?: IDocument;
  /**
   * Warnings raised while rebuilding the documents, most importantly persisted overrides that
   * could not be restored. Collected across every document so the caller can surface them —
   * without this they would die with the per-document result and the loss would be invisible.
   */
  warnings: DocumentLoadWarning[];
}

/**
 * The collection of the Document handling logic. In order to avoid circular dependency, the common routines
 * to be used by the format specific document services such as {@link XmlSchemaDocumentService} and
 * {@link JsonSchemaDocumentService} have been split into {@link DocumentUtilService}.
 *
 * @see DocumentUtilService
 * @see XmlSchemaDocumentService
 * @see JsonSchemaDocumentService
 * @see XPathService
 */
export class DocumentService {
  /**
   * Creates {@link DocumentDefinition} object and an appropriate implementation of {@link IDocument} object by
   * consuming metadata such as {@link DocumentType}, {@link DocumentDefinitionType} `Document ID` and schema files.
   * @see createPrimitiveDocument
   *
   * @param api
   * @param documentType
   * @param schemaType
   * @param documentId
   * @param schemaFilePaths
   * @param namespaceMap
   */
  static async createDocument(
    api: IMetadataApi,
    documentType: DocumentType,
    schemaType: DocumentDefinitionType,
    documentId: string,
    schemaFilePaths: string[],
    namespaceMap: Record<string, string> = {},
  ): Promise<CreateDocumentResult> {
    try {
      const docId = documentType === DocumentType.PARAM ? documentId : BODY_DOCUMENT_ID;
      const documentDefinition = await DocumentService.doCreateDocumentDefinition(
        api,
        documentType,
        schemaType,
        docId,
        schemaFilePaths,
      );
      if (!documentDefinition) {
        return { validationStatus: 'error', errors: [{ message: 'Could not read schema file(s)' }] };
      }

      return DocumentService.doCreateDocumentFromDefinition(documentDefinition, namespaceMap);
      /* eslint-disable @typescript-eslint/no-explicit-any */
    } catch (error: any) {
      const errorMessage = error?.message || 'Unknown validation error';
      return { validationStatus: 'error', errors: [{ message: errorMessage }] };
    }
  }

  /**
   * Creates {@link DocumentDefinition} object and a {@link PrimitiveDocument} object.
   * @see createDocument
   *
   * @param documentType
   * @param schemaType
   * @param documentId
   */
  static createPrimitiveDocument(
    documentType: DocumentType,
    schemaType: DocumentDefinitionType,
    documentId: string,
  ): CreateDocumentResult {
    const definition = new DocumentDefinition(documentType, schemaType, documentId);
    const doc = new PrimitiveDocument(definition);
    return { validationStatus: 'success', documentDefinition: definition, document: doc };
  }

  private static async doCreateDocumentDefinition(
    api: IMetadataApi,
    documentType: DocumentType,
    definitionType: DocumentDefinitionType,
    documentId: string,
    schemaFilePaths: string[],
  ): Promise<DocumentDefinition | undefined> {
    if (!schemaFilePaths || schemaFilePaths.length === 0) return;
    const loaded = new Map<string, string>();
    const fileContentPromises: Promise<void>[] = [];
    schemaFilePaths.forEach((path: string) => {
      const promise = api.getResourceContent(path).then((content: string | undefined) => {
        if (content) loaded.set(path, content);
      });
      fileContentPromises.push(promise);
    });
    await Promise.allSettled(fileContentPromises);
    // Key the contents in attach order: entry inference depends on it, not on which read finished first.
    const fileContents: Record<string, string> = {};
    for (const path of schemaFilePaths) {
      const content = loaded.get(path);
      if (content) fileContents[path] = content;
    }
    return new DocumentDefinition(documentType, definitionType, documentId, fileContents);
  }

  private static doCreateDocumentFromDefinition(
    definition: DocumentDefinition,
    namespaceMap: Record<string, string> = {},
  ): CreateDocumentResult {
    switch (definition.definitionType) {
      case DocumentDefinitionType.Primitive: {
        const document = new PrimitiveDocument(definition);
        return {
          validationStatus: 'success',
          documentDefinition: definition,
          document,
          rootElementOptions: [],
        };
      }
      case DocumentDefinitionType.XML_SCHEMA:
        return XmlSchemaDocumentService.createXmlSchemaDocument(definition, namespaceMap);
      case DocumentDefinitionType.JSON_SCHEMA:
        return JsonSchemaDocumentService.createJsonSchemaDocument(definition, namespaceMap);
      default:
        return {
          validationStatus: 'error',
          errors: [{ message: `Unsupported definition type: ${definition.definitionType}` }],
        };
    }
  }

  /**
   * Removes a schema file from the definition and re-creates the document with updated analysis.
   * Delegates to {@link XmlSchemaDocumentService.removeSchemaFile} or
   * {@link JsonSchemaDocumentService.removeSchemaFile} based on the definition type.
   *
   * @param definition - The current document definition containing schema files
   * @param filePath - The key of the schema file to remove from {@link DocumentDefinition.definitionFiles}
   * @param namespaceMap
   * @returns A {@link CreateDocumentResult} with updated validation status, errors/warnings, and definition
   */
  static removeSchemaFile(
    definition: DocumentDefinition,
    filePath: string,
    namespaceMap: Record<string, string> = {},
  ): CreateDocumentResult {
    switch (definition.definitionType) {
      case DocumentDefinitionType.XML_SCHEMA:
        return XmlSchemaDocumentService.removeSchemaFile(definition, filePath, namespaceMap);
      case DocumentDefinitionType.JSON_SCHEMA:
        return JsonSchemaDocumentService.removeSchemaFile(definition, filePath, namespaceMap);
      default:
        return {
          validationStatus: 'error',
          errors: [{ message: `removeSchemaFile is not supported for definition type: ${definition.definitionType}` }],
        };
    }
  }

  /**
   * Updates the root element of an {@link XmlSchemaDocument}.
   * Non-XML schema documents are returned unchanged.
   * @param document - The document to update
   * @param rootElementOption - The new root element to use
   * @returns The updated document
   */
  static updateRootElement(document: IDocument, rootElementOption: RootElementOption): IDocument {
    if (!(document instanceof XmlSchemaDocument)) return document;

    return XmlSchemaDocumentService.updateRootElement(document, rootElementOption);
  }

  /**
   * Returns the qualified name of the root element for an {@link XmlSchemaDocument}.
   * Returns null for non-XML schema documents.
   * @param document - The document to inspect
   * @returns The root element QName, or null if not applicable
   */
  static getRootElementQName(document?: IDocument) {
    if (!(document instanceof XmlSchemaDocument)) return null;
    return document.rootElement?.getQName();
  }

  /**
   * Registers namespace prefixes declared on XML schemas in the document into the provided namespaceMap.
   * Skips default (empty), xml, and xmlns prefixes, empty URIs, standard namespace URIs, and any
   * prefix or URI already present in namespaceMap.
   * No-op for non-XmlSchemaDocument instances.
   * @param document - The document to inspect for XML schema namespace declarations
   * @param namespaceMap - The map to register discovered namespaces into (mutated in place)
   */
  static registerSchemaNamespaces(document: IDocument, namespaceMap: Record<string, string>): void {
    if (!(document instanceof XmlSchemaDocument)) return;

    const standardUris = new Set<string>([NS_XML, ...Object.values(STANDARD_NAMESPACE_MAP)]);
    for (const schema of document.xmlSchemaCollection.getUserSchemas()) {
      const context = schema.getNamespaceContext();
      if (!context) continue;
      for (const prefix of context.getDeclaredPrefixes()) {
        if (!prefix || prefix === 'xml' || prefix === 'xmlns') continue;
        const uri = context.getNamespaceURI(prefix);
        if (!uri || standardUris.has(uri)) continue;
        if (Object.prototype.hasOwnProperty.call(namespaceMap, prefix) || Object.values(namespaceMap).includes(uri))
          continue;
        namespaceMap[prefix] = uri;
      }
    }
  }

  /**
   * Registers namespace prefixes declared on XML schemas across target, source, and parameter documents.
   * Priority order: Target body > Source body > Source parameters.
   * @param namespaceMap - The map to register discovered namespaces into (mutated in place)
   * @param targetBodyDocument - The target body document
   * @param sourceBodyDocument - The source body document
   * @param sourceParameterMap - The map of source parameter documents
   */
  static registerAllSchemaNamespaces(
    namespaceMap: Record<string, string>,
    targetBodyDocument?: IDocument,
    sourceBodyDocument?: IDocument,
    sourceParameterMap?: Map<string, IDocument>,
  ): void {
    if (targetBodyDocument) {
      DocumentService.registerSchemaNamespaces(targetBodyDocument, namespaceMap);
    }
    if (sourceBodyDocument) {
      DocumentService.registerSchemaNamespaces(sourceBodyDocument, namespaceMap);
    }
    if (sourceParameterMap) {
      for (const doc of sourceParameterMap.values()) {
        DocumentService.registerSchemaNamespaces(doc, namespaceMap);
      }
    }
  }

  /**
   * Creates the initial set of source and target documents from a {@link DocumentInitializationModel}.
   * @param initModel - The initialization model containing document definitions
   * @param namespaceMap
   * @returns An object containing the source body document, source parameter map, and target body document; or null if no model is provided
   */
  static createInitialDocuments(
    initModel?: DocumentInitializationModel,
    namespaceMap: Record<string, string> = {},
  ): InitialDocumentsSet | null {
    if (!initModel) return null;
    const answer: InitialDocumentsSet = {
      sourceParameterMap: new Map<string, IDocument>(),
      warnings: [],
    };
    const create = (definition: DocumentDefinition, documentType: DocumentType, documentId: string) => {
      const result = DocumentService.doCreateDocumentFromDefinition(definition, namespaceMap);
      for (const warning of result.warnings ?? []) {
        answer.warnings.push({ ...warning, documentType, documentId });
      }
      return result;
    };
    if (initModel.sourceBody) {
      const result = create(initModel.sourceBody, DocumentType.SOURCE_BODY, BODY_DOCUMENT_ID);
      if (result.document) answer.sourceBodyDocument = result.document;
    }
    if (initModel.sourceParameters) {
      for (const [key, value] of Object.entries(initModel.sourceParameters)) {
        const result = create(value, DocumentType.PARAM, key);
        answer.sourceParameterMap.set(key, result.document ?? new PrimitiveDocument(value));
      }
    }
    if (initModel.targetBody) {
      const result = create(initModel.targetBody, DocumentType.TARGET_BODY, BODY_DOCUMENT_ID);
      if (result.document) answer.targetBodyDocument = result.document;
    }
    return answer;
  }

  /**
   * Checks whether a field belongs to the given document.
   * Verifies document type and document ID before searching descendants.
   * @param document - The document to check
   * @param field - The field to locate
   * @returns true if the field belongs to the document, false otherwise
   */
  static hasField(document: IDocument, field: IField) {
    if (
      document.documentType !== field.ownerDocument.documentType ||
      document.documentId !== field.ownerDocument.documentId
    )
      return false;
    if (document instanceof PrimitiveDocument && document === field) return true;

    return DocumentService.isDescendant(document, field);
  }

  /**
   * Checks whether a field is a descendant of the given parent field or document.
   * Recurses through child fields and choice members.
   * @param parent - The parent field or document to search within
   * @param child - The field to look for
   * @returns true if child is a descendant of parent, false otherwise
   */
  static isDescendant(parent: IField | IDocument, child: IField): boolean {
    for (const f of parent.fields) {
      if (f === child || DocumentService.isDescendant(f, child)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Resolves the source document that an absolute XPath references.
   * If the path contains a document reference name (xsl:param), looks it up
   * in the parameter map; otherwise returns the body document.
   */
  static resolveSourceDocument(
    absolutePath: PathExpression,
    namespaceMap: Record<string, string>,
    sourceBodyDocument: IDocument,
    sourceParameterMap: Map<string, IDocument>,
  ): IDocument | undefined {
    if (absolutePath.documentReferenceName) {
      return Array.from(sourceParameterMap.values()).find(
        (doc) => doc.getReferenceId(namespaceMap) === absolutePath.documentReferenceName,
      );
    }
    return sourceBodyDocument;
  }

  /**
   * Collects non-Container descendant fields up to a given depth,
   * resolving type fragments and traversing through wrappers transparently.
   */
  static collectDescendantFields(
    parent: IField | IDocument,
    maxDepth: number,
    depth: number = 0,
    visited: Set<IField> = new Set(),
  ): IField[] {
    if (depth >= maxDepth) return [];
    const result: IField[] = [];

    for (const field of parent.fields) {
      if (visited.has(field)) continue;
      visited.add(field);

      const resolved = DocumentUtilService.resolveTypeFragment(field);
      if (resolved.wrapperKind) {
        result.push(...DocumentService.collectDescendantFields(resolved, maxDepth, depth, visited));
      } else {
        if (resolved.type !== Types.Container) result.push(resolved);
        if (resolved.fields.length > 0) {
          result.push(...DocumentService.collectDescendantFields(resolved, maxDepth, depth + 1, visited));
        }
      }
    }
    return result;
  }

  /**
   * Finds the field in the given document that corresponds to the given field from another document.
   * Navigates by matching name, namespace, and isAttribute along the field's ancestor stack.
   * @param document - The document to search in
   * @param field - The field from another document to match against
   * @returns The compatible field if found, undefined otherwise
   */
  static getCompatibleField(document: IDocument, field: IField): IField | undefined {
    if (document instanceof PrimitiveDocument) return field instanceof PrimitiveDocument ? document : undefined;
    if (field instanceof PrimitiveDocument) return undefined;

    let left: IField | undefined = undefined;
    const fieldStack = DocumentUtilService.getFieldStack(field, true);
    for (const right of fieldStack.slice().reverse()) {
      const parent: IParentType = left ?? document;
      if (right.wrapperKind === 'choice' || right.wrapperKind === 'sequence') {
        const kind = right.wrapperKind;
        const rightWrappers: IField[] = right.parent.fields.filter((f) => f.wrapperKind === kind);
        const leftWrappers: IField[] = parent.fields.filter((f) => f.wrapperKind === kind);
        const wrapperIndex: number = rightWrappers.indexOf(right);
        const wrapperFound: IField | undefined = wrapperIndex >= 0 ? leftWrappers[wrapperIndex] : undefined;
        if (!wrapperFound) return undefined;
        left = wrapperFound;
        continue;
      }
      const found = DocumentService.findCompatibleFieldInParent(parent, right);
      if (!found) return undefined;
      left = found;
    }
    return left;
  }

  private static findCompatibleFieldInParent(parent: IParentType, right: IField): IField | undefined {
    const directChild = parent.fields.find((leftTest: IField) => {
      const isAttributeOrElementMatching = leftTest.isAttribute === right.isAttribute;
      const isNamespaceMatching =
        !leftTest.ownerDocument.isNamespaceAware ||
        !right.ownerDocument.isNamespaceAware ||
        leftTest.namespaceURI === right.namespaceURI;
      return isAttributeOrElementMatching && isNamespaceMatching && leftTest.name === right.name;
    });
    if (directChild) return directChild;

    for (const parentField of parent.fields) {
      if (parentField.wrapperKind) {
        const found = DocumentService.findCompatibleFieldInWrapper(parentField, right);
        if (found) return found;
      }
    }
    return undefined;
  }

  private static findCompatibleFieldInWrapper(wrapperField: IField, target: IField): IField | undefined {
    for (const member of wrapperField.fields) {
      const isAttributeOrElementMatching = member.isAttribute === target.isAttribute;
      const isNamespaceMatching =
        !member.ownerDocument.isNamespaceAware ||
        !target.ownerDocument.isNamespaceAware ||
        member.namespaceURI === target.namespaceURI;
      if (isAttributeOrElementMatching && isNamespaceMatching && member.name === target.name) {
        return member;
      }
      if (member.wrapperKind) {
        const nested = this.findCompatibleFieldInWrapper(member, target);
        if (nested) return nested;
      }
    }
    return undefined;
  }

  /**
   * Navigates the document tree using XPath path segments and returns the field at the path.
   * @param namespaces - Namespace prefix to URI mapping for XPath resolution
   * @param document - The document to navigate within
   * @param pathSegments - Ordered array of path segments from root to target field
   * @returns The field at the specified path, or undefined if not found
   */
  static getFieldFromPathSegments(
    namespaces: { [p: string]: string },
    document: IDocument,
    pathSegments: PathSegment[],
  ) {
    let parent: IDocument | IField = document;

    for (const segment of pathSegments) {
      if (!segment) continue;

      const found = DocumentService.findFieldBySegmentInParent(parent, namespaces, segment);
      if (!found) {
        return undefined;
      }
      parent = found;
    }
    return parent;
  }

  private static findFieldBySegmentInParent(
    parent: IDocument | IField,
    namespaces: { [p: string]: string },
    segment: PathSegment,
  ): IField | undefined {
    const directChild = parent.fields.find((f) => {
      const resolvedField = DocumentUtilService.resolveTypeFragment(f);
      return XPathService.matchSegment(namespaces, resolvedField, segment);
    });
    if (directChild) return directChild;

    for (const field of parent.fields) {
      if (field.wrapperKind) {
        const found = DocumentService.findFieldInWrapperBySegment(namespaces, field, segment);
        if (found) return found;
      }
    }
    return undefined;
  }

  private static findFieldInWrapperBySegment(
    namespaces: { [p: string]: string },
    wrapperField: IField,
    segment: PathSegment,
  ): IField | undefined {
    for (const member of wrapperField.fields) {
      const resolvedField = DocumentUtilService.resolveTypeFragment(member);
      if (XPathService.matchSegment(namespaces, resolvedField, segment)) {
        return member;
      }
      if (member.wrapperKind) {
        const nested = this.findFieldInWrapperBySegment(namespaces, member, segment);
        if (nested) return nested;
      }
    }
    return undefined;
  }

  /**
   * Returns true if the given parent is a field rather than a document.
   * @param parent - The parent field or document to inspect
   * @returns true if parent is a field, false if it is a document
   */
  static isNonPrimitiveField(parent: IParentType) {
    return parent && !('documentType' in parent);
  }

  /**
   * Checks whether a field is recursive, i.e. its type also appears in its ancestor chain.
   * @param field - The field to check
   * @returns true if the field is recursive, false otherwise
   */
  static isRecursiveField(field: IField) {
    const name = field.name;
    const namespace = field.namespaceURI;
    const stack = DocumentUtilService.getFieldStack(field);
    return stack.some((f) => f.name === name && f.namespaceURI === namespace);
  }

  /**
   * Returns true if the document is not a primitive document and has at least one field.
   * @param document - The document to inspect
   * @returns true if the document has fields, false otherwise
   */
  static hasFields(document: IDocument) {
    return !(document instanceof PrimitiveDocument) && document.fields.length > 0;
  }

  /**
   * Returns true if the field can have child fields.
   * Attributes are never considered to have children in XML Schema.
   * @param field - The field to inspect
   * @returns true if the field has or can have children, false otherwise
   */
  static hasChildren(field: IField) {
    // Attributes cannot have children in XML Schema
    if (field.isAttribute) return false;
    return field.fields.length > 0 || field.namedTypeFragmentRefs.length > 0;
  }

  /**
   * Returns true if the field has element (non-attribute) child fields.
   * Used to determine whether `xsl:value-of` is valid: value-of is not appropriate
   * for container fields with element children (mixed content is not supported).
   * For XML it reads only state that is complete right after parsing, so resolving the field does not change the
   * answer: the element children of named types that have not been adopted yet are read through
   * {@link DocumentUtilService.collectTypeFragments} without resolving them, and a type that cannot be found counts as
   * having element children. `xs:any` wildcards are not modeled by the parser and do not count. For JSON the field type
   * decides: object and array fields count as having element children even when the schema declares no properties or
   * items, because their XML representation (`map`/`array`) cannot hold text.
   * @param field - The field to inspect
   * @returns true if the field has or can have element children, false otherwise
   */
  static hasElementChildren(field: IField): boolean {
    if (field.isAttribute) return false;
    if (field.ownerDocument.definitionType === DocumentDefinitionType.JSON_SCHEMA) {
      return field.type === Types.Container || field.type === Types.Array;
    }
    if (field.fields.some((child) => !child.isAttribute)) return true;
    const { fragments, unresolvedRefs } = DocumentUtilService.collectTypeFragments(field);
    return (
      unresolvedRefs.length > 0 || fragments.some((fragment) => fragment.fields.some((child) => !child.isAttribute))
    );
  }

  /**
   * Returns true if `xsl:copy-of` can write into a target document of the given definition type.
   * A JSON document is written through its XML representation (`map`, `array`, `string`, ...), where
   * the JSON key is a `key` attribute rather than a qualified element name, so a copied source node
   * cannot stand for one of its fields. A primitive document always receives a primitive value, so a
   * copy-of there would write an XML fragment as text.
   * @param targetDefinitionType - The definition type of the target document
   * @returns false for JSON Schema and primitive documents, true otherwise
   */
  static isCopyOfSupported(targetDefinitionType: DocumentDefinitionType): boolean {
    return (
      targetDefinitionType !== DocumentDefinitionType.JSON_SCHEMA &&
      targetDefinitionType !== DocumentDefinitionType.Primitive
    );
  }

  /**
   * Walks up through the chain of enclosing transparent compositors (xs:choice / xs:sequence) and
   * returns the nearest one that repeats, or `undefined` when none does. xs:choice and xs:sequence
   * are transparent compositors (not XML elements): when one repeats, the fields nested inside it
   * repeat with it across instances. A real element is opaque and stops the walk — a scalar under a
   * repeating element is not itself a collection (that repeat is handled at the element's own mapping
   * level). It backs {@link isFieldInsideCollectionChoiceWrapper} and so the schema-level
   * {@link isCollectionField}.
   *
   * An abstract wrapper also stops this walk, so it never sees a repeating compositor or abstract wrapper
   * above one. {@link getCardinality} is the walk that passes through every wrapper kind and multiplies the
   * bounds; it backs the node-level answer in `VisualizationUtilService.getCardinality`.
   * @param field - The field whose ancestor compositors to inspect
   * @returns the nearest repeating enclosing choice/sequence compositor, or `undefined`
   */
  static getEnclosingCollectionCompositor(field: IField): IField | undefined {
    const parent = field.parent;
    if (!('wrapperKind' in parent) || (parent.wrapperKind !== 'choice' && parent.wrapperKind !== 'sequence')) {
      return undefined;
    }
    return Occurrence.isCollection(parent) ? parent : DocumentService.getEnclosingCollectionCompositor(parent);
  }

  /**
   * Resolves the own and the effective occurrence, and the target minimum, of a field from the field and its
   * wrapper ancestors (xs:choice, xs:sequence and abstract element) up to the first real element or document.
   * It never reads a node's wrapper back-reference or the parent row, so every node class that shows the field
   * gets the same answer.
   *
   * - A field without a wrapper parent: `own` and `effective` are its own bounds, and `targetMinOccurs` is its
   *   own `minOccurs`.
   * - A member of an abstract wrapper (substitution group member): `own` is the wrapper's own bounds, those of
   *   the particle that references the head. `effective` is the wrapper's effective occurrence, with a minimum
   *   of 0 when the wrapper has two or more members. `targetMinOccurs` is the wrapper's. The wrapper is not
   *   counted a second time.
   * - A child of a choice or sequence wrapper: `own` is its own bounds. The effective maximum is the own maximum
   *   times the wrapper's effective maximum, `unbounded` if either is. The effective minimum is 0 when the
   *   wrapper is a choice with two or more alternatives, otherwise the product of the minimums.
   *   `targetMinOccurs` is the own `minOccurs` times the wrapper's `targetMinOccurs`, whatever the number of
   *   alternatives, because the selected alternative is the one that is written.
   *
   * The values are computed over the wrapper fields the document model keeps, so bounds the model does not
   * keep are not part of them.
   * @param field - The field to resolve
   * @returns the field's own and effective occurrence, and its target minimum
   */
  static getCardinality(field: IField): FieldCardinality {
    const parent = field.parent;
    if (!DocumentService.isWrapperParent(parent)) {
      const own = new Occurrence(field.minOccurs, field.maxOccurs);
      return new FieldCardinality(own, own, field.minOccurs);
    }
    const parentCardinality = DocumentService.getCardinality(parent);
    if (parent.wrapperKind === 'abstract') {
      if (!DocumentService.hasAlternatives(parent)) return parentCardinality;
      return new FieldCardinality(
        parentCardinality.own,
        new Occurrence(0, parentCardinality.effective.maxOccurs),
        parentCardinality.targetMinOccurs,
      );
    }
    const own = new Occurrence(field.minOccurs, field.maxOccurs);
    const targetMinOccurs = own.minOccurs * parentCardinality.targetMinOccurs;
    const maxOccurs = DocumentService.multiplyMaxOccurs(own.maxOccurs, parentCardinality.effective.maxOccurs);
    if (parent.wrapperKind === 'choice' && DocumentService.hasAlternatives(parent)) {
      return new FieldCardinality(own, new Occurrence(0, maxOccurs), targetMinOccurs);
    }
    const minOccurs = own.minOccurs * parentCardinality.effective.minOccurs;
    return new FieldCardinality(own, new Occurrence(minOccurs, maxOccurs), targetMinOccurs);
  }

  private static isWrapperParent(parent: IParentType | undefined): parent is IField {
    return parent !== undefined && 'wrapperKind' in parent && parent.wrapperKind !== undefined;
  }

  private static hasAlternatives(wrapper: IField): boolean {
    return wrapper.fields.length >= 2;
  }

  private static multiplyMaxOccurs(left: MaxOccursType, right: MaxOccursType): MaxOccursType {
    if (left === 'unbounded' || right === 'unbounded') return 'unbounded';
    return left * right;
  }

  /**
   * Returns true if the field inherits collection (repeating) semantics from an enclosing repeating
   * xs:choice / xs:sequence compositor. See {@link getEnclosingCollectionCompositor} for how the
   * ancestor chain is walked and why real elements stop the walk.
   * @param field - The field to inspect
   * @returns true if the field is inside a repeating choice/sequence compositor, false otherwise
   */
  static isFieldInsideCollectionChoiceWrapper(field: IField): boolean {
    return DocumentService.getEnclosingCollectionCompositor(field) !== undefined;
  }

  /**
   * Returns true if the field represents a collection: its own `maxOccurs` makes it one (see
   * {@link Occurrence.isCollection}), or it sits inside an enclosing repeating xs:choice / xs:sequence
   * compositor and inherits the repeating nature from it (see {@link getEnclosingCollectionCompositor} for
   * where that inheritance stops). Only the field's own ancestor chain is read, never a node's wrapper
   * back-reference.
   *
   * This is a schema-level answer. It stops at an abstract wrapper, so for a member of a repeating abstract
   * wrapper it can differ from {@link getCardinality}'s `isRepeating`. For the question "does this tree row
   * repeat", which the collection icon and the collection-gated mapping actions ask, use
   * `VisualizationUtilService.isCollectionField`.
   * @param field - The field to inspect
   * @returns true if the field is a collection, false otherwise
   */
  static isCollectionField(field: IField) {
    return Occurrence.isCollection(field) || DocumentService.isFieldInsideCollectionChoiceWrapper(field);
  }

  /**
   * Renames a document and updates all nested field paths to reflect the new document ID.
   * Modifies the document and its fields in place.
   * @param document - The document to rename
   * @param newDocumentId - The new document ID to assign
   */
  static renameDocument(document: IDocument, newDocumentId: string): void {
    document.documentId = newDocumentId;
    document.name = newDocumentId;
    if ('displayName' in document) {
      document.displayName = newDocumentId;
    }
    document.path.documentId = newDocumentId;
    DocumentService.renameFields(document, newDocumentId);
  }

  private static renameFields(parent: IParentType, parentPathSegment: string) {
    for (const field of parent.fields) {
      field.path.documentId = parentPathSegment;
      if ('ownerDocument' in field && field.ownerDocument.documentId !== parentPathSegment) {
        field.ownerDocument.documentId = parentPathSegment;
      }
      if (field.fields?.length > 0) {
        DocumentService.renameFields(field, parentPathSegment);
      }
    }
  }
}
