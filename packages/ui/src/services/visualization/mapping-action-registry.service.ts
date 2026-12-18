import {
  ChooseItem,
  CopyOfSelector,
  FieldItem,
  ForEachGroupItem,
  ForEachItem,
  IfItem,
  InstructionItem,
  MappingItem,
  MappingTree,
  OtherwiseItem,
  UnknownMappingItem,
  ValueSelector,
  VariableItem,
  WhenItem,
} from '../../models/datamapper/mapping';
import {
  IMappingAction,
  IMappingContextMenuAction,
  MappingActionGroup,
  MappingActionKind,
} from '../../models/datamapper/mapping-action';
import {
  AddMappingNodeData,
  CopyOfFieldNodeData,
  FieldItemNodeData,
  ForEachCapableNodeData,
  MappingNodeData,
  TargetDocumentNodeData,
  TargetFieldNodeData,
  TargetNodeData,
  VariableNodeData,
} from '../../models/datamapper/visualization';
import { useDocumentTreeStore } from '../../store/document-tree.store';
import { DocumentService } from '../document/document.service';
import { MappingService } from '../mapping/mapping.service';
import { FieldCandidateService } from './field-candidate.service';
import { MappingActionService } from './mapping-action.service';
import { TargetRenderService } from './target-render.service';
import { VisualizationUtilService } from './visualization-util.service';

/**
 * Static service that owns the action registry for the DataMapper
 * visualization layer.
 *
 * Determines which actions ({@link MappingActionKind}) are available for a
 * given target node and provides context menu item definitions. Delegates
 * actual mutations to {@link MappingActionService}.
 */
export class MappingActionRegistryService {
  private static allowForEachCurrentGroup(nodeData: TargetNodeData): boolean {
    let current: TargetNodeData | undefined = nodeData;
    while (current) {
      if (current instanceof MappingNodeData) {
        if (current.mapping instanceof ForEachGroupItem) return true;
        if (current.mapping instanceof ForEachItem && current.mapping.expression === 'current-group()') return false;
      }
      current = 'parent' in current ? current.parent : undefined;
    }
    return false;
  }

  /** A row that is a bare copy-of drawn on a field's row (see {@link isStandaloneCopyOf} for one with its own row): it can be wrapped or removed but holds no children. */
  private static isCopyOfRow(n: TargetNodeData): boolean {
    return n instanceof CopyOfFieldNodeData;
  }

  /**
   * A copy-of that has a row of its own, e.g. one anchored on several fields, rather than one drawn on a field's
   * row. Together with {@link isCopyOfRow} it covers every copy-of row: they are kept apart because
   * {@link isCopyOfRow} is also how the other actions tell a field-drawn copy-of from any other row.
   */
  private static isStandaloneCopyOf(n: TargetNodeData): boolean {
    return (
      VisualizationUtilService.isMappingNode(n) &&
      n.mapping instanceof CopyOfSelector &&
      !(n instanceof CopyOfFieldNodeData)
    );
  }

  /**
   * Whether the row may be wrapped with an `if` or a `choose`. Field rows, copy-of rows and other non-selector
   * mappings may. Value-of rows and `when`, `otherwise`, `if` and `choose` rows may not.
   */
  private static canWrapWithInstruction(n: TargetNodeData): boolean {
    return (
      !VisualizationUtilService.isMappingNode(n) ||
      MappingActionRegistryService.isCopyOfRow(n) ||
      MappingActionRegistryService.isStandaloneCopyOf(n) ||
      !MappingActionRegistryService.mappingIsOneOf(ValueSelector, WhenItem, OtherwiseItem, IfItem, ChooseItem)(n)
    );
  }

  private static mappingIsOneOf(...types: Array<abstract new (...args: never[]) => MappingItem>) {
    return (n: TargetNodeData): boolean =>
      VisualizationUtilService.isMappingNode(n) && types.some((t) => n.mapping instanceof t);
  }

  private static isContextMenuAction(def: IMappingAction): def is IMappingContextMenuAction {
    return 'getLabel' in def;
  }

  /**
   * Whether the element or document that receives the output of this instruction row can hold text: a field
   * without element children, or the root of a primitive target. Variable content is not authored at all
   * ({@link isInVariable}).
   */
  private static outputParentAcceptsText(n: MappingNodeData): boolean {
    const outputParent = MappingService.findOutputParent(n.mapping);
    if (outputParent instanceof FieldItem) return !DocumentService.hasElementChildren(outputParent.field);
    return outputParent instanceof MappingTree && n.isPrimitive;
  }

  /**
   * Whether the row is a variable or sits inside one. The DataMapper does not author variable content yet: a
   * variable has content only when imported XSLT gives it one, and giving content to a variable that uses
   * `select` makes the serializer drop the expression. A row without a mapping is judged by the nearest row
   * above it that has one.
   */
  private static isInVariable(n: TargetNodeData): boolean {
    let row = n;
    while (!row.mapping && row instanceof TargetFieldNodeData) row = row.parent;
    let current = row.mapping;
    while (current instanceof MappingItem) {
      if (current instanceof VariableItem) return true;
      current = current.parent;
    }
    return false;
  }

  /**
   * Whether the row is a copy-of row or sits anywhere below one. A copied subtree is not mapped field by field,
   * so every row below a copy-of row carries no mapping, and the nearest row above it that has one is the
   * copy-of row itself. Duplicate is not offered there. On a direct child it would write the new field inside
   * `xsl:copy-of`. On a deeper row it would turn the copy-of into a field item, silently dropping every other
   * copied child.
   */
  private static isInCopyOf(n: TargetNodeData): boolean {
    let row = n;
    while (!row.mapping && row instanceof TargetFieldNodeData) row = row.parent;
    return row instanceof CopyOfFieldNodeData;
  }

  private static readonly ACTION_REGISTRY: (IMappingAction | IMappingContextMenuAction)[] = [
    {
      key: MappingActionKind.ContextMenu,
      isAllowed: (n) => {
        if (n instanceof AddMappingNodeData) return true;
        if (n instanceof TargetDocumentNodeData) return n.isPrimitive;
        if (VisualizationUtilService.isFieldNode(n)) return true;
        if (MappingActionRegistryService.isStandaloneCopyOf(n)) return true;
        return (
          VisualizationUtilService.isMappingNode(n) &&
          !MappingActionRegistryService.mappingIsOneOf(ValueSelector, UnknownMappingItem)(n)
        );
      },
    },
    {
      key: MappingActionKind.Delete,
      isAllowed: (n) => {
        if (n instanceof AddMappingNodeData) return false;
        if (n instanceof CopyOfFieldNodeData) return true;
        if (n instanceof FieldItemNodeData)
          return (
            (n.mapping instanceof FieldItem && n.mapping.isUserCreated) || MappingActionService.hasValueSelector(n)
          );
        if (VisualizationUtilService.isFieldNode(n) || n instanceof TargetDocumentNodeData)
          return MappingActionService.hasValueSelector(n);
        return VisualizationUtilService.isMappingNode(n);
      },
    },
    {
      key: MappingActionKind.Sort,
      testId: 'transformation-actions-sort',
      getLabel: (n) => {
        const mapping = n.mapping;
        if (mapping instanceof ForEachItem && mapping.sortItems?.length > 0) {
          return 'Edit Sort';
        }
        return 'Configure Sort';
      },
      apply: (_n, { openModal }) => {
        openModal(MappingActionKind.Sort);
      },
      isAllowed: MappingActionRegistryService.mappingIsOneOf(ForEachItem),
    },
    {
      key: MappingActionKind.ForEachGroupConfig,
      testId: 'transformation-actions-foreach-group-config',
      getLabel: () => 'Configure for-each-group',
      apply: (_n, { openModal }) => {
        openModal(MappingActionKind.ForEachGroupConfig);
      },
      isAllowed: MappingActionRegistryService.mappingIsOneOf(ForEachGroupItem),
    },
    {
      key: MappingActionKind.Comment,
      testId: 'transformation-actions-comment',
      getLabel: (n) => (n.mapping instanceof MappingItem && n.mapping.comment ? 'Edit Comment' : 'Add Comment'),
      apply: (_n, { openModal }) => {
        openModal(MappingActionKind.Comment);
      },
      isAllowed: (n) => n.mapping instanceof MappingItem,
    },
    {
      key: MappingActionKind.ValueSelector,
      testId: 'transformation-actions-selector',
      getLabel: () => 'Add value selector (value-of)',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyValueOfSelector(n);
        onUpdate();
      },
      isAllowed: (n) => {
        if (n instanceof AddMappingNodeData) return false;
        if (MappingActionRegistryService.isCopyOfRow(n)) return false;
        if (VisualizationUtilService.isUnselectedWrapperField(n)) return false;
        if (MappingActionRegistryService.isInVariable(n)) return false;
        // Check element-children constraint for both unmapped field nodes (TargetFieldNodeData)
        // and mapped field nodes (FieldItemNodeData). The check must happen before the
        // isMappingNode branch because FieldItemNodeData IS a MappingNodeData — once a child
        // mapping is created on a container, the parent becomes FieldItemNodeData, which would
        // otherwise bypass this guard.
        const field = VisualizationUtilService.getField(n);
        if (field && DocumentService.hasElementChildren(field)) return false;
        if (!VisualizationUtilService.isMappingNode(n)) return true;
        const canHoldValueOf = !MappingActionRegistryService.mappingIsOneOf(
          ValueSelector,
          ForEachItem,
          ForEachGroupItem,
          ChooseItem,
          UnknownMappingItem,
        )(n);
        return (
          canHoldValueOf &&
          (!(n.mapping instanceof InstructionItem) || MappingActionRegistryService.outputParentAcceptsText(n))
        );
      },
      isDisabled: (n) => MappingActionService.hasValueOfSelector(n),
    },
    {
      key: MappingActionKind.CopyOfSelector,
      testId: 'transformation-actions-copy-of',
      getLabel: () => 'Add copy selector (copy-of)',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyCopyOfSelector(n);
        onUpdate();
      },
      isAllowed: (n) => {
        if (n instanceof AddMappingNodeData) return false;
        if (MappingActionRegistryService.isCopyOfRow(n)) return false;
        if (VisualizationUtilService.isUnselectedWrapperField(n)) return false;
        if (MappingActionRegistryService.isInVariable(n)) return false;
        if (!DocumentService.isCopyOfSupported(n.mappingTree?.documentDefinitionType)) return false;
        if (!VisualizationUtilService.isMappingNode(n)) return true;
        return !MappingActionRegistryService.mappingIsOneOf(
          ValueSelector,
          ForEachItem,
          ForEachGroupItem,
          ChooseItem,
          UnknownMappingItem,
        )(n);
      },
      isDisabled: (n) => VisualizationUtilService.isFieldNode(n) && !DocumentService.hasChildren(n.field),
    },
    {
      key: MappingActionKind.When,
      testId: 'transformation-actions-when',
      getLabel: () => 'Add "when"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyWhen(n);
        onUpdate();
      },
      isAllowed: MappingActionRegistryService.mappingIsOneOf(ChooseItem),
    },
    {
      key: MappingActionKind.Otherwise,
      testId: 'transformation-actions-otherwise',
      getLabel: () => 'Add "otherwise"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyOtherwise(n);
        onUpdate();
      },
      isAllowed: (n) =>
        VisualizationUtilService.isMappingNode(n) && n.mapping instanceof ChooseItem && !n.mapping.otherwise,
    },
    {
      key: MappingActionKind.ForEach,
      testId: 'transformation-actions-foreach',
      group: MappingActionGroup.WrapWithInstruction,
      getLabel: () => 'Wrap with "for-each"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyForEach(n as ForEachCapableNodeData);
        onUpdate();
      },
      isAllowed: (n) =>
        n instanceof AddMappingNodeData ||
        (VisualizationUtilService.isFieldNode(n) &&
          !MappingActionRegistryService.isCopyOfRow(n) &&
          VisualizationUtilService.isCollectionField(n)),
    },
    {
      key: MappingActionKind.ForEachGroup,
      testId: 'transformation-actions-foreachgroup',
      group: MappingActionGroup.WrapWithInstruction,
      getLabel: () => 'Wrap with "for-each-group"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyForEachGroup(n as ForEachCapableNodeData);
        onUpdate();
      },
      isAllowed: (n) =>
        n instanceof AddMappingNodeData ||
        (VisualizationUtilService.isFieldNode(n) &&
          !MappingActionRegistryService.isCopyOfRow(n) &&
          VisualizationUtilService.isCollectionField(n)),
    },
    {
      key: MappingActionKind.ForEachCurrentGroup,
      testId: 'transformation-actions-foreach-current-group',
      group: MappingActionGroup.WrapWithInstruction,
      getLabel: () => 'Wrap with "for-each current-group()"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyForEachCurrentGroup(n as ForEachCapableNodeData);
        onUpdate();
      },
      isAllowed: (n) => {
        if (n instanceof AddMappingNodeData) return false;
        if (!VisualizationUtilService.isFieldNode(n) || MappingActionRegistryService.isCopyOfRow(n)) return false;
        if (!VisualizationUtilService.isCollectionField(n)) return false;
        return MappingActionRegistryService.allowForEachCurrentGroup(n);
      },
    },
    {
      key: MappingActionKind.If,
      testId: 'transformation-actions-if',
      group: MappingActionGroup.WrapWithInstruction,
      getLabel: () => 'Wrap with "if"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyIf(n);
        onUpdate();
      },
      isAllowed: (n) => MappingActionRegistryService.canWrapWithInstruction(n),
    },
    {
      key: MappingActionKind.Choose,
      testId: 'transformation-actions-choose',
      group: MappingActionGroup.WrapWithInstruction,
      getLabel: () => 'Wrap with "choose-when-otherwise"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyChooseWhenOtherwise(n);
        onUpdate();
      },
      isAllowed: (n) => MappingActionRegistryService.canWrapWithInstruction(n),
    },
    {
      key: MappingActionKind.InnerForEach,
      testId: 'transformation-actions-foreach-inner',
      group: MappingActionGroup.InnerInstruction,
      getLabel: () => 'Inner "for-each"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyInnerForEach(n);
        onUpdate();
      },
      isAllowed: (n) =>
        !VisualizationUtilService.isUnselectedWrapperField(n) &&
        !MappingActionRegistryService.isCopyOfRow(n) &&
        (n instanceof AddMappingNodeData ||
          VisualizationUtilService.isFieldNode(n) ||
          MappingActionRegistryService.mappingIsOneOf(ForEachItem, ForEachGroupItem)(n)),
    },
    {
      key: MappingActionKind.InnerForEachGroup,
      testId: 'transformation-actions-foreachgroup-inner',
      group: MappingActionGroup.InnerInstruction,
      getLabel: () => 'Inner "for-each-group"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyInnerForEachGroup(n);
        onUpdate();
      },
      isAllowed: (n) =>
        !VisualizationUtilService.isUnselectedWrapperField(n) &&
        !MappingActionRegistryService.isCopyOfRow(n) &&
        (n instanceof AddMappingNodeData ||
          VisualizationUtilService.isFieldNode(n) ||
          MappingActionRegistryService.mappingIsOneOf(ForEachItem, ForEachGroupItem)(n)),
    },
    {
      key: MappingActionKind.InnerForEachCurrentGroup,
      testId: 'transformation-actions-foreach-current-group-inner',
      group: MappingActionGroup.InnerInstruction,
      getLabel: () => 'Inner "for-each current-group()"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyInnerForEachCurrentGroup(n);
        onUpdate();
      },
      isAllowed: (n) => {
        if (n instanceof AddMappingNodeData) return false;
        if (MappingActionRegistryService.isCopyOfRow(n)) return false;
        if (VisualizationUtilService.isUnselectedWrapperField(n)) return false;
        const nodeTypeAllowed =
          VisualizationUtilService.isFieldNode(n) ||
          MappingActionRegistryService.mappingIsOneOf(ForEachItem, ForEachGroupItem)(n);
        if (!nodeTypeAllowed) return false;
        return MappingActionRegistryService.allowForEachCurrentGroup(n);
      },
    },
    {
      key: MappingActionKind.InnerChoose,
      testId: 'transformation-actions-choose-inner',
      group: MappingActionGroup.InnerInstruction,
      getLabel: () => 'Inner "choose-when-otherwise"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyInnerChooseWhenOtherwise(n);
        onUpdate();
      },
      isAllowed: (n) =>
        !VisualizationUtilService.isUnselectedWrapperField(n) &&
        !MappingActionRegistryService.isCopyOfRow(n) &&
        (VisualizationUtilService.isFieldNode(n) ||
          MappingActionRegistryService.mappingIsOneOf(ForEachItem, ForEachGroupItem)(n)),
    },
    {
      key: MappingActionKind.InnerIf,
      testId: 'transformation-actions-if-inner',
      group: MappingActionGroup.InnerInstruction,
      getLabel: () => 'Inner "if"',
      apply: (n, { onUpdate }) => {
        MappingActionService.applyInnerIf(n);
        onUpdate();
      },
      isAllowed: (n) =>
        !VisualizationUtilService.isUnselectedWrapperField(n) &&
        !MappingActionRegistryService.isCopyOfRow(n) &&
        (VisualizationUtilService.isFieldNode(n) ||
          MappingActionRegistryService.mappingIsOneOf(ForEachItem, ForEachGroupItem, IfItem)(n)),
    },
    {
      key: MappingActionKind.Variable,
      testId: 'transformation-actions-variable',
      getLabel: () => 'Add variable',
      apply: (n) => {
        useDocumentTreeStore.getState().setAddingVariableTo(n.path.toString());
      },
      isAllowed: (n) => {
        if (n instanceof VariableNodeData) return false;
        if (n instanceof TargetDocumentNodeData) return false;
        if (MappingActionRegistryService.isCopyOfRow(n)) return false;
        if (VisualizationUtilService.isUnselectedWrapperField(n)) return false;
        if (VisualizationUtilService.isFieldNode(n)) return DocumentService.hasChildren(n.field);
        return (
          VisualizationUtilService.isMappingNode(n) &&
          !MappingActionRegistryService.mappingIsOneOf(ValueSelector, ChooseItem, UnknownMappingItem)(n)
        );
      },
    },
    {
      key: MappingActionKind.RenameVariable,
      testId: 'transformation-actions-rename-variable',
      getLabel: () => 'Rename variable',
      apply: (n) => {
        if (n instanceof VariableNodeData) {
          useDocumentTreeStore.getState().setRenamingVariable(n.mapping.id);
        }
      },
      isAllowed: (n) => n instanceof VariableNodeData,
    },
    {
      key: MappingActionKind.Duplicate,
      testId: 'transformation-actions-duplicate',
      getLabel: (n) => {
        if (VisualizationUtilService.isMappingNode(n) && n.mapping instanceof IfItem) {
          return 'Duplicate "if"';
        }
        return 'Duplicate';
      },
      apply: (n, { onUpdate }) => {
        if (VisualizationUtilService.isMappingNode(n) && n.mapping instanceof IfItem) {
          MappingActionService.duplicateIf(n);
        } else if (VisualizationUtilService.isFieldNode(n) && !(n instanceof CopyOfFieldNodeData)) {
          MappingActionService.duplicateFieldNode(n);
        }
        onUpdate();
      },
      isAllowed: (n) => {
        if (VisualizationUtilService.isMappingNode(n) && n.mapping instanceof IfItem) return true;
        if (VisualizationUtilService.isFieldNode(n) && !MappingActionRegistryService.isInCopyOf(n)) {
          return VisualizationUtilService.isCollectionField(n);
        }
        return false;
      },
    },
    {
      key: MappingActionKind.AddField,
      testId: 'transformation-actions-add-field',
      getLabel: () => 'Add field',
      apply: (_n, { openModal }) => {
        openModal(MappingActionKind.AddField);
      },
      isAllowed: (n) => {
        if (
          !(
            n.mapping instanceof WhenItem ||
            n.mapping instanceof OtherwiseItem ||
            n.mapping instanceof IfItem ||
            n.mapping instanceof ForEachItem ||
            n.mapping instanceof ForEachGroupItem
          )
        )
          return false;
        let current = n.mapping.parent;
        while (current instanceof MappingItem) {
          if (current instanceof FieldItem) return DocumentService.hasChildren(current.field);
          current = current.parent;
        }
        return false;
      },
      isDisabled: (n) => {
        if (!(n.mapping instanceof MappingItem)) return true;
        let forEachContext = n.mapping instanceof ForEachItem || n.mapping instanceof ForEachGroupItem;
        let current: MappingItem = n.mapping;
        while (current.parent instanceof MappingItem) {
          current = current.parent;
          if (!forEachContext && (current instanceof ForEachItem || current instanceof ForEachGroupItem))
            forEachContext = true;
          if (current instanceof FieldItem) {
            const existingFieldItems = n.mapping.children.filter((c): c is FieldItem => c instanceof FieldItem);
            const result = FieldCandidateService.computeAddFieldCandidates(
              current.field.fields,
              current.mappingTree.namespaceMap,
              existingFieldItems,
              { forEachContext },
            );
            return result.candidates.length === 0;
          }
        }
        return true;
      },
    },
    {
      key: MappingActionKind.RemoveOptionalGuard,
      testId: 'transformation-actions-remove-optional-guard',
      getLabel: () => 'Remove optional guard',
      apply: (n, { onUpdate }) => {
        if (n instanceof FieldItemNodeData || n instanceof CopyOfFieldNodeData) {
          MappingActionService.removeOptionalGuard(n);
        }
        onUpdate();
      },
      isAllowed: (n) => (n instanceof FieldItemNodeData || n instanceof CopyOfFieldNodeData) && !!n.autoOptionalIfItem,
    },
    {
      key: MappingActionKind.AddOptionalGuard,
      testId: 'transformation-actions-add-optional-guard',
      getLabel: () => 'Add optional guard',
      apply: (n, { onUpdate }) => {
        if (n instanceof FieldItemNodeData || n instanceof CopyOfFieldNodeData) {
          MappingActionService.addOptionalGuard(n);
        }
        onUpdate();
      },
      isAllowed: (n) =>
        (n instanceof FieldItemNodeData || n instanceof CopyOfFieldNodeData) &&
        !n.autoOptionalIfItem &&
        TargetRenderService.canAddOptionalGuard(n),
    },
  ];

  /**
   * Returns the set of {@link MappingActionKind} values permitted for the given
   * target node. Callers should convert the result to a `Set` for O(1) membership
   * tests when rendering multiple action controls.
   *
   * @param nodeData - The target node whose capabilities are evaluated.
   * @returns An array of allowed action identifiers for this node.
   */
  static getAllowedActions(nodeData: TargetNodeData): MappingActionKind[] {
    return MappingActionRegistryService.ACTION_REGISTRY.filter((def) => def.isAllowed(nodeData)).map((def) => def.key);
  }

  /**
   * Whether the single action `kind` is permitted for `nodeData`. Cheaper than
   * {@link getAllowedActions} for a caller that needs only a few kinds on every render, because it
   * doesn't evaluate the other actions' checks, such as the source lookup of "Add optional guard".
   *
   * @param nodeData - The target node whose capability is evaluated.
   * @param kind - The action to check.
   * @returns `true` if the action is permitted for this node.
   */
  static isActionAllowed(nodeData: TargetNodeData, kind: MappingActionKind): boolean {
    return MappingActionRegistryService.ACTION_REGISTRY.some((def) => def.key === kind && def.isAllowed(nodeData));
  }

  /**
   * Returns the context menu action definitions that are allowed for the given
   * target node. Each returned entry carries its label, testId, and apply callback.
   *
   * @param nodeData - The target node whose menu items are evaluated.
   * @returns An array of allowed context menu action definitions.
   */
  static getMappingContextMenuItems(nodeData: TargetNodeData): IMappingContextMenuAction[] {
    return MappingActionRegistryService.ACTION_REGISTRY.filter(
      (def): def is IMappingContextMenuAction =>
        MappingActionRegistryService.isContextMenuAction(def) && def.isAllowed(nodeData),
    );
  }
}
