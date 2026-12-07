import { AlertProps } from '@patternfly/react-core';

import { ConnectionPortRef } from './connection-port';
import { DocumentType, IDocument, IField, PrimitiveDocument } from './document';
import {
  CopyOfSelector,
  FieldItem,
  IExpressionHolder,
  IfItem,
  IFunctionDefinition,
  MappingItem,
  MappingParentType,
  MappingTree,
  UnknownMappingItem,
  VariableItem,
} from './mapping';
import { NodePath, variableNodePath } from './nodepath';
import { Types } from './types';
import { XPathOutputKind } from './xpath';

/**
 * Base interface for all visualization nodes in the DataMapper tree.
 * Every node on both the source and target sides implements this interface.
 */
export interface NodeData {
  /** Raw display name sourced from `IField.displayName` or the document/mapping name. For choice wrapper nodes use {@link VisualizationService.createNodeTitle} to obtain the rendered title. */
  title: string;
  /** The document this node belongs to, present on document-level nodes. */
  document?: IDocument;
  /** The field type, present on field nodes. */
  type?: Types;
  /** Stable identifier used for keying and DnD operations. */
  id: string;
  /**
   * {@link NodePath} representing this node's position in the **visual document tree**.
   * Unselected choice wrappers are rendered nodes and have their own path segment,
   * unlike in the mapping tree where `xs:choice` has no counterpart.
   * See {@link TargetRenderService.computeTargetPath} for the bridge between
   * mapping tree and visual tree paths.
   */
  path: NodePath;
  /** `true` for source-side nodes, `false` for target-side nodes. */
  isSource: boolean;
  /** `true` when the owning document is a {@link PrimitiveDocument}. */
  isPrimitive: boolean;
  /** `true` when this node represents a top-level document (source or target body). */
  isDocument: boolean;
}

/**
 * Extension of {@link NodeData} for nodes whose associated mapping item carries
 * an editable XPath expression. Used by {@link XPathInputAction} to accept both
 * target-side and source-side variable nodes.
 */
export interface ExpressionHolderNodeData extends NodeData {
  mapping?: MappingParentType;
}

/**
 * Extension of {@link ExpressionHolderNodeData} for target-side nodes that carry mapping information.
 */
export interface TargetNodeData extends ExpressionHolderNodeData {
  /** The root mapping tree for the target document. */
  mappingTree: MappingTree;
  /**
   * What the target tree renders for the structural snapshot this node was built from. Copied from
   * the parent like {@link mappingTree}, so subtrees parsed later still apply the same decisions.
   */
  renderIndex: TargetRenderIndex;
}

/**
 * The source documents a target-render decision is made against: an optional guard is only
 * see-through while its source resolves to exactly one optional field.
 */
export interface ISourceDocumentContext {
  sourceParameterMap: Map<string, IDocument>;
  sourceBody: IDocument;
}

/** Where a `xsl:copy-of` was drawn in a render snapshot. */
export interface CopyOfRenderPlacement {
  /** The field row the copy-of sits on, or `undefined` when it is a node of its own. */
  field: IField | undefined;
  /**
   * The schema-earliest field a standalone (non-1-to-1) copy-of is anchored on, or `undefined` when it
   * names none. Tracked separately from `field` because a multi-field copy-of can keep the same anchor
   * while losing its 1-to-1 `field` (or vice versa), which a single combined property would miss.
   */
  anchor: IField | undefined;
  /** Whether it renders and serializes before its siblings. */
  leads: boolean;
  /**
   * What the copy-of writes, which decides whether it is drawn with the attribute rows, after them, or with the
   * element rows. Compared by value: even `EMPTY` versus `CHILDREN` matters, because it can turn an enclosing
   * instruction from one that writes only attributes into one that writes both.
   */
  outputKind: XPathOutputKind;
}

/**
 * The render decisions for one structural snapshot of the {@link MappingTree}: which `xsl:if`
 * guards are absorbed into their field's row, where each `xsl:copy-of` was drawn, and the target
 * path the mapping lines of each item end on.
 *
 * Built once per structural snapshot by {@link TargetRenderService.buildIndex} and read by node
 * creation, mapping links and row actions, so they all agree on which guards are see-through. Row
 * paths are still built by node creation, so for a selected wrapper member the recorded path can
 * differ from the row's. Keystrokes don't produce a new snapshot, so while the user types, lines
 * follow the live expression but end on the snapshot's paths. Values are resolved when the index is
 * built, because mapping items are shared with the live tree and mutated in place.
 */
export class TargetRenderIndex {
  /** An index without a snapshot, for code that runs without a `DataMapperProvider`, such as unit tests. */
  static readonly EMPTY = new TargetRenderIndex(new Map(), new Map(), undefined);

  /**
   * @param absorbedFields - each see-through guard, with the field row that absorbs it
   * @param targetPaths - the target path the lines of each item end on, for every item that has a
   *   row or anchors inline selectors
   * @param sourceContext - a live handle on the source documents the decisions were made with, not a copy
   * @param copyOfPlacements - the {@link CopyOfRenderPlacement} of each `xsl:copy-of`, compared with the
   *   live expression to tell when an edit moved it.
   * @param generation - increases with every index {@link TargetRenderService.buildIndex} builds, so a
   *   newer snapshot can be told from an older one by a number, which store state can hold cheaply;
   *   `0` for {@link EMPTY}
   */
  constructor(
    private readonly absorbedFields: ReadonlyMap<IfItem, FieldItem | CopyOfSelector>,
    private readonly targetPaths: ReadonlyMap<MappingItem, string>,
    readonly sourceContext: ISourceDocumentContext | undefined,
    readonly generation: number = 0,
    private readonly copyOfPlacements: ReadonlyMap<CopyOfSelector, CopyOfRenderPlacement> = new Map(),
  ) {}

  getCopyOfPlacement(selector: CopyOfSelector): CopyOfRenderPlacement | undefined {
    return this.copyOfPlacements.get(selector);
  }

  /** `false` only for {@link EMPTY}, which code without a `DataMapperProvider` gets. */
  get hasSnapshot(): boolean {
    return this.generation > 0;
  }

  getAbsorbingField(ifItem: IfItem): FieldItem | CopyOfSelector | undefined {
    return this.absorbedFields.get(ifItem);
  }

  isAbsorbed(item: MappingParentType | undefined): boolean {
    return item instanceof IfItem && this.absorbedFields.has(item);
  }

  getSnapshotPath(item: MappingItem): string | undefined {
    return this.targetPaths.get(item);
  }
}

/** Union of all valid source-side node types. */
export type SourceNodeDataType =
  | DocumentNodeData
  | FieldNodeData
  | ChoiceFieldNodeData
  | AbstractFieldNodeData
  | SequenceFieldNodeData
  | SourceVariableNodeData;
/** Union of all valid target-side node types. */
export type TargetNodeDataType =
  | TargetDocumentNodeData
  | TargetFieldNodeData
  | TargetChoiceFieldNodeData
  | TargetAbstractFieldNodeData
  | TargetSequenceFieldNodeData;

/** Target node types that support for-each wrapping. */
export type ForEachCapableNodeData = TargetFieldNodeData | FieldItemNodeData | AddMappingNodeData;

/**
 * Visualization node for a source or target document root.
 * Its `title` is set to the document's `documentId`.
 */
export class DocumentNodeData implements NodeData {
  static getId(document: IDocument): string {
    return DocumentNodeData.formatNodeId(document.documentType, document.documentId);
  }

  static formatNodeId(documentType: DocumentType, documentId: string): string {
    return `doc-${documentType}-${documentId}`;
  }

  constructor(document: IDocument) {
    this.title = document.documentId;
    this.id = DocumentNodeData.getId(document);
    this.path = NodePath.fromDocument(document.documentType, document.documentId);
    this.document = document;
    this.isSource = document.documentType !== DocumentType.TARGET_BODY;
    this.isPrimitive = document instanceof PrimitiveDocument;
  }

  document: IDocument;
  title: string;
  id: string;
  path: NodePath;
  isSource: boolean;
  isPrimitive: boolean;
  isDocument = true;
}

/**
 * Visualization node for a target document root.
 * Extends {@link DocumentNodeData} with the root {@link MappingTree}.
 */
export class TargetDocumentNodeData extends DocumentNodeData implements TargetNodeData {
  constructor(document: IDocument, mappingTree: MappingTree, renderIndex: TargetRenderIndex = TargetRenderIndex.EMPTY) {
    super(document);
    this.mappingTree = mappingTree;
    this.mappingTree.targetDocument = document;
    this.mapping = mappingTree;
    this.renderIndex = renderIndex;
  }
  mappingTree: MappingTree;
  mapping: MappingTree;
  renderIndex: TargetRenderIndex;
}

/**
 * Visualization node for a regular (non-choice) source or target field.
 * Its `title` is set to `field.displayName`.
 */
export class FieldNodeData implements NodeData {
  constructor(
    public parent: NodeData,
    public field: IField,
  ) {
    this.title = field.displayName;
    this.id = field.id;
    this.type = field.type;
    this.path = NodePath.childOf(parent.path, this.id);
    this.isSource = parent.isSource;
    this.isPrimitive = parent.isPrimitive;
  }

  title: string;
  id: string;
  type: Types;
  path: NodePath;
  isSource: boolean;
  isPrimitive: boolean;
  isDocument = false;
}

/**
 * Visualization node for a target field with an optional associated {@link FieldItem} mapping.
 */
export class TargetFieldNodeData extends FieldNodeData implements TargetNodeData {
  constructor(
    public parent: TargetNodeData,
    public field: IField,
    public mapping?: FieldItem,
  ) {
    super(parent, field);
    this.mappingTree = parent.mappingTree;
    this.renderIndex = parent.renderIndex;
  }
  mappingTree: MappingTree;
  renderIndex: TargetRenderIndex;
}

/**
 * Visualization node for a source xs:choice field.
 *
 * When `choiceField` is `undefined`, this node represents an **unselected** choice wrapper:
 * `field` is the choice wrapper itself (`wrapperKind: 'choice'`) and {@link VisualizationService.createNodeTitle}
 * returns the member list label (e.g. `"(email | phone)"`). {@link NodeTitle} renders a
 * `<Label>choice</Label>` badge alongside the italic member list in this state.
 *
 * When `choiceField` is set, a member has been selected: `field` is the selected member and
 * `choiceField` holds the choice wrapper. {@link VisualizationService.createNodeTitle} returns
 * the member's own display name and {@link NodeTitle} renders it as a plain field title.
 */
export class ChoiceFieldNodeData extends FieldNodeData {
  /** The choice wrapper field when a member is selected; `undefined` for the unselected wrapper itself. */
  choiceField?: IField;
}

/**
 * Target-side counterpart of {@link ChoiceFieldNodeData}.
 * Carries the same selected/unselected semantics; see that class for details.
 *
 * The {@link path} is a {@link NodePath} representing this node's position in the
 * **visual document tree**. When unselected (`field.wrapperKind === 'choice'`), the choice
 * wrapper IS a rendered node and therefore has its own path segment — even though
 * `xs:choice` is a schema compositor (not an XML element) that won't appear in XPath
 * or the XSLT output structure.
 *
 * Note: the mapping tree ({@link MappingItem.nodePath}) does not include choice wrapper
 * segments because the mapping tree mirrors the XSLT output structure. The bridge between
 * visual and mapping tree paths is handled by
 * {@link TargetRenderService.computeTargetPath}.
 */
export class TargetChoiceFieldNodeData extends TargetFieldNodeData {
  /** The choice wrapper field when a member is selected; `undefined` for the unselected wrapper itself. */
  choiceField?: IField;
}

/**
 * Visualization node for a source abstract element wrapper field.
 *
 * When `abstractField` is `undefined`, this node represents an **unselected** abstract wrapper:
 * `field` is the abstract wrapper itself (`wrapperKind: 'abstract'`) and
 * {@link VisualizationService.createNodeTitle} returns the candidate list label
 * (e.g. `"(Cat | Dog | Fish)"`).
 *
 * When `abstractField` is set, a candidate has been selected: `field` is the selected
 * candidate and `abstractField` holds the abstract wrapper.
 */
export class AbstractFieldNodeData extends FieldNodeData {
  /** The abstract wrapper field when a member is selected; `undefined` for the unselected wrapper itself. */
  abstractField?: IField;
}

/**
 * Target-side counterpart of {@link AbstractFieldNodeData}.
 * Carries the same selected/unselected semantics.
 */
export class TargetAbstractFieldNodeData extends TargetFieldNodeData {
  /** The abstract wrapper field when a member is selected; `undefined` for the unselected wrapper itself. */
  abstractField?: IField;
}

/**
 * Visualization node for a source xs:sequence wrapper field inside an xs:choice.
 * Sequence wrappers have no selection mechanism of their own — they always render all children.
 *
 * When this sequence is the selected member of an enclosing xs:choice, `choiceField` holds that
 * choice wrapper (mirroring {@link ChoiceFieldNodeData.choiceField}). It lets the choice context
 * menu treat the node as a selected branch so the selection can be changed or cleared. It is
 * `undefined` for a sequence not rendered as a selected choice branch.
 */
export class SequenceFieldNodeData extends FieldNodeData {
  /** The enclosing choice wrapper when this sequence is the selected choice member; otherwise `undefined`. */
  choiceField?: IField;
}

/**
 * Target-side counterpart of {@link SequenceFieldNodeData}.
 */
export class TargetSequenceFieldNodeData extends TargetFieldNodeData {
  /** The enclosing choice wrapper when this sequence is the selected choice member; otherwise `undefined`. */
  choiceField?: IField;
}

/**
 * Visualization node for a mapping item (e.g. `if`, `choose`, `forEach`, `valueSelector`).
 * Its `title` is set to `mapping.name`.
 */
export class MappingNodeData implements TargetNodeData {
  constructor(
    public parent: TargetNodeData,
    public mapping: MappingItem,
  ) {
    this.title = mapping.name;
    this.id = mapping.id;
    this.path = NodePath.childOf(parent.path, this.id);
    this.isPrimitive = parent.isPrimitive;
    this.mappingTree = parent.mappingTree;
    this.renderIndex = parent.renderIndex;
  }

  title: string;
  id: string;
  path: NodePath;
  isSource = false;
  isPrimitive: boolean;
  isDocument = false;
  mappingTree: MappingTree;
  renderIndex: TargetRenderIndex;
}

/**
 * Visualization node for a {@link FieldItem} mapping — a mapping item that is directly tied to
 * a document field. Its `title` is overridden to `mapping.field.displayName` so the node label
 * matches the field name rather than the generic mapping name.
 */
export class FieldItemNodeData extends MappingNodeData {
  constructor(
    public parent: TargetNodeData,
    public mapping: FieldItem,
    public wrapperField?: IField,
  ) {
    super(parent, mapping);
    this.title = mapping.field.displayName;
    this.field = mapping.field;
  }
  public field: IField;
  /**
   * The see-through optional guard absorbed into this field's row, as decided by the node's
   * {@link TargetRenderIndex}. Absent when the field has no see-through guard in this snapshot.
   */
  public autoOptionalIfItem?: IfItem;
}

/**
 * Visualization node for a {@link CopyOfSelector} that is 1-to-1 with a target field, so it is drawn on
 * that field's row (with a "copy" badge) instead of as a node of its own. The selector stays a standalone
 * mapping item; {@link CopyOfPlacementService.classifyItem} decides, on every tree build, that it belongs here.
 */
export class CopyOfFieldNodeData extends MappingNodeData {
  constructor(
    public parent: TargetNodeData,
    public mapping: CopyOfSelector,
    public field: IField,
  ) {
    super(parent, mapping);
    this.title = field.displayName;
  }
  /** The see-through optional guard absorbed into this row, as {@link FieldItemNodeData.autoOptionalIfItem}. */
  public autoOptionalIfItem?: IfItem;
}

export class UnknownMappingNodeData extends MappingNodeData {
  constructor(
    public parent: TargetNodeData,
    public mapping: UnknownMappingItem,
  ) {
    super(parent, mapping);
  }
}

export class VariableNodeData extends MappingNodeData {
  constructor(
    public parent: TargetNodeData,
    public mapping: VariableItem,
  ) {
    super(parent, mapping);
    this.title = mapping.name;
  }

  get displayTitle(): string {
    return `$${this.title}`;
  }
}

/**
 * Placeholder node rendered when a collection field already has a mapping and the user can add
 * an additional one. Its `title` is the field name and its `id` is prefixed with `"add-mapping-"`.
 */
export class AddMappingNodeData implements TargetNodeData {
  constructor(
    public parent: TargetNodeData,
    public field: IField,
  ) {
    const ID_PREFIX = 'add-mapping-';
    this.id = ID_PREFIX + field.id;
    this.path = NodePath.childOf(parent.path, this.id);
    this.title = field.name;
    this.isPrimitive = parent.isPrimitive;
    this.mappingTree = parent.mappingTree;
    this.renderIndex = parent.renderIndex;
  }
  id: string;
  isPrimitive: boolean;
  isSource = false;
  isDocument = false;
  mappingTree: MappingTree;
  renderIndex: TargetRenderIndex;
  path: NodePath;
  title: string;
}

class SimpleNodePath extends NodePath {
  constructor(public path: string) {
    super();
  }
  toString() {
    return this.path;
  }
}

/**
 * Sentinel node used to represent the expression editor panel in the visualization graph.
 * Not part of the document or mapping tree — used only for canvas wiring.
 */
export class EditorNodeData implements NodeData {
  constructor(public mapping: IExpressionHolder & MappingItem) {}
  id: string = 'editor';
  isPrimitive: boolean = false;
  isSource: boolean = false;
  isDocument: boolean = false;
  path: NodePath = new SimpleNodePath('Editor');
  title: string = 'Editor';
}

/**
 * Visualization node for a DataMapper function available in the function palette.
 * Always on the source side (`isSource: true`).
 */
export class FunctionNodeData implements NodeData {
  constructor(public functionDefinition: IFunctionDefinition) {
    this.id = functionDefinition.name;
    this.title = functionDefinition.displayName;
    this.path = new SimpleNodePath('Func:' + functionDefinition.name);
  }

  id: string;
  isPrimitive: boolean = false;
  isSource: boolean = true;
  isDocument: boolean = false;
  path: NodePath;
  title: string;
}

/**
 * Visualization node for an `xsl:variable` item on the source side.
 * Represents a draggable `$varName` reference in the source panel.
 * Follows the same pattern as {@link FunctionNodeData} — no `document` or `field`,
 * just a synthetic node whose DnD produces a `$varName` XPath expression.
 * Always on the source side (`isSource: true`, `isPrimitive: true`).
 */
export class SourceVariableNodeData implements ExpressionHolderNodeData {
  constructor(public variable: VariableItem) {
    this.id = `var-${variable.id}`;
    this.title = `$${variable.name}`;
    this.path = new SimpleNodePath(variableNodePath(variable.id));
  }

  id: string;
  title: string;
  path: NodePath;
  isSource = true;
  isPrimitive = true;
  isDocument = false;

  get mapping(): VariableItem {
    return this.variable;
  }
}

export enum MappingLineStyle {
  COPY_OF = 'copy-of',
  COMPLETE = 'complete',
  REGULAR = 'regular',
  PARTIAL = 'partial',
  OUT_OF_VIEW = 'out-of-view',
}

/** Describes a drawn mapping line between a source and a target node. */
export interface IMappingLink {
  sourceNodePath: string;
  targetNodePath: string;
  sourceDocumentNodeId: string;
  targetDocumentNodeId: string;
  isSelected: boolean;
  lineStyle: MappingLineStyle;
  /**
   * Where the source end of this line retracts to once the source document's ports disappear
   * because its section was collapsed or hidden. Resolved here, by the producer that still holds
   * the typed document, so the renderer never has to infer a section from an ID string.
   * Undefined for body documents, which have no collapsible section.
   */
  sourceSectionAnchor?: ConnectionPortRef;
}

/** SVG line endpoint coordinates. */
export type LineCoord = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

/** Full props for rendering a single mapping line in the SVG overlay. */
export type LineProps = LineCoord & {
  sourceNodePath: string;
  targetNodePath: string;
  isSelected: boolean;
  isSourceEdge: boolean;
  isTargetEdge: boolean;
  lineStyle: MappingLineStyle;
};

/**
 * Props passed to the alert notification handler.
 *
 * `timeout` follows PatternFly: omitted means the alert dismisses itself after the default delay.
 * Pass `false` for an alert the user must not miss — one reporting that something was dropped
 * rather than something that merely happened, where a toast that expires unread is no report.
 */
export type SendAlertProps = Required<Pick<AlertProps, 'variant' | 'title'>> &
  Partial<Pick<AlertProps, 'key' | 'timeout'>> & { description?: string };

export enum NameValidationStatus {
  EMPTY,
  SUCCESS,
  ERROR,
}

export interface NameValidation {
  status: NameValidationStatus;
  error?: string;
}
