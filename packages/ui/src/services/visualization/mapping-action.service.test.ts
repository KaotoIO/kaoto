import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
  IField,
  PrimitiveDocument,
} from '../../models/datamapper/document';
import {
  ChooseItem,
  CopyOfSelector,
  FieldItem,
  ForEachGroupItem,
  ForEachItem,
  IfItem,
  MappingItem,
  MappingTree,
  OtherwiseItem,
  UnknownMappingItem,
  ValueOfSelector,
  ValueOfType,
  ValueSelector,
  VariableItem,
  WhenItem,
} from '../../models/datamapper/mapping';
import { MappingActionKind } from '../../models/datamapper/mapping-action';
import { Types } from '../../models/datamapper/types';
import {
  AddMappingNodeData,
  ChoiceFieldNodeData,
  CopyOfFieldNodeData,
  DocumentNodeData,
  FieldItemNodeData,
  FieldNodeData,
  MappingNodeData,
  NodeData,
  TargetAbstractFieldNodeData,
  TargetChoiceFieldNodeData,
  TargetDocumentNodeData,
  TargetFieldNodeData,
  TargetNodeData,
  TargetRenderIndex,
  UnknownMappingNodeData,
  VariableNodeData,
} from '../../models/datamapper/visualization';
import { useDocumentTreeStore } from '../../store/document-tree.store';
import {
  createTargetTree,
  descendantRow,
  documentRows,
  findField,
  forEachRow,
  NOTIFICATION,
  NS_CHOICE_ABSTRACT,
  NS_POC,
  NS_SUBSTITUTION,
  parseXsdDocument,
  repeatingChoiceOf,
  rowNamed,
  rowWhere,
  selectFirstChoiceMember,
} from '../../stubs/datamapper/cardinality-test-helpers';
import {
  getAdtInXsd,
  getAttributeRefXsd,
  getCamelSpringXsd,
  getChoiceRepeatingAbstractCatXslt,
  getChoiceRepeatingAbstractXsd,
  getChoiceRepeatingContainerMemberXsd,
  getChoiceRepeatingMemberXsd,
  getChoiceWithAbstractXsd,
  getConditionalMappingsToShipOrderXslt,
  getFieldSubstitutionXsd,
  getShipOrderToShipOrderXslt,
  getShipOrderValueOfInContainerXslt,
  getUnknownApplyTemplateXslt,
  TestUtil,
} from '../../stubs/datamapper/data-mapper';
import { createGuardedCsvCopyOfRow, expectNoDecisionChange } from '../../stubs/datamapper/target-render-test-helpers';
import { XmlSchemaCollection } from '../../xml-schema-ts';
import { FieldOverrideService } from '../document/field-override.service';
import { XmlSchemaDocument, XmlSchemaField } from '../document/xml-schema/xml-schema-document.model';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { MappingService } from '../mapping/mapping.service';
import { MappingSerializerService } from '../mapping/mapping-serializer.service';
import { MappingActionService } from './mapping-action.service';
import { MappingActionRegistryService } from './mapping-action-registry.service';
import { TargetRenderService } from './target-render.service';
import { VisualizationService } from './visualization.service';
import { VisualizationUtilService } from './visualization-util.service';

describe('MappingActionService', () => {
  let sourceDoc: XmlSchemaDocument;
  let sourceDocNode: DocumentNodeData;
  let targetDoc: XmlSchemaDocument;
  let paramsMap: Map<string, IDocument>;
  let tree: MappingTree;
  let targetDocNode: TargetDocumentNodeData;

  beforeEach(() => {
    sourceDoc = TestUtil.createSourceOrderDoc();
    sourceDocNode = new DocumentNodeData(sourceDoc);
    targetDoc = TestUtil.createTargetOrderDoc();
    paramsMap = TestUtil.createParameterMap();
    tree = new MappingTree(targetDoc.documentType, targetDoc.documentId, DocumentDefinitionType.XML_SCHEMA);
  });

  describe('without pre-populated mappings', () => {
    beforeEach(() => {
      targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
    });

    describe('applyValueOfSelector()', () => {
      it('should apply value-of selector on a container field', () => {
        expect(tree.children).toHaveLength(0);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        useDocumentTreeStore.getState().clearXPathInputFocusRequest();
        MappingActionService.applyValueOfSelector(docChildren[0] as TargetNodeData);

        expect(tree.children).toHaveLength(1);
        expect(tree.children[0].children[0] instanceof ValueSelector).toBeTruthy();
        expect(useDocumentTreeStore.getState().targetXPathInputForFocus).toBe(tree.children[0].nodePath.toString());
      });

      it('should apply value-of selector on primitive target body', () => {
        const primitiveTargetDoc = new PrimitiveDocument(
          new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
        );
        tree = new MappingTree(
          primitiveTargetDoc.documentType,
          primitiveTargetDoc.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        targetDocNode = new TargetDocumentNodeData(primitiveTargetDoc, tree);
        MappingActionService.applyValueOfSelector(targetDocNode);

        expect(VisualizationService.hasChildren(targetDocNode)).toBeFalsy();
        const targetDocChildren = VisualizationService.generatePrimitiveDocumentChildren(targetDocNode);
        expect(targetDocChildren).toHaveLength(0);
      });

      it('should apply value-of when copy-of already exists', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        MappingActionService.applyCopyOfSelector(docChildren[0] as TargetNodeData);

        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        MappingActionService.applyValueOfSelector(updatedDocChildren[0] as TargetNodeData);

        const shipOrderFieldItem = tree.children[0] as FieldItem;
        expect(shipOrderFieldItem.children.filter((child) => child instanceof CopyOfSelector)).toHaveLength(1);
        expect(shipOrderFieldItem.children.filter((child) => child instanceof ValueOfSelector)).toHaveLength(1);
        expect(useDocumentTreeStore.getState().targetXPathInputForFocus).toBe(shipOrderFieldItem.nodePath.toString());
      });

      it('should create VALUE ValueSelector for element field', () => {
        expect(tree.children).toHaveLength(0);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        expect(shipOrderChildren[1].title).toBe('OrderPerson');
        MappingActionService.applyValueOfSelector(shipOrderChildren[1] as TargetNodeData);

        const shipOrderFI = tree.children[0] as FieldItem;
        const orderPersonFI = shipOrderFI.children[0] as FieldItem;
        expect(orderPersonFI.children).toHaveLength(1);
        const vs = orderPersonFI.children[0] as ValueOfSelector;
        expect(vs).toBeInstanceOf(ValueOfSelector);
        expect(vs.valueType).toBe(ValueOfType.VALUE);
      });

      it('should create ATTRIBUTE ValueSelector for attribute field', () => {
        expect(tree.children).toHaveLength(0);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        expect(shipOrderChildren[0].title).toBe('OrderId');
        MappingActionService.applyValueOfSelector(shipOrderChildren[0] as TargetNodeData);

        const shipOrderFI = tree.children[0] as FieldItem;
        const orderIdFI = shipOrderFI.children[0] as FieldItem;
        expect(orderIdFI.children).toHaveLength(1);
        const vs = orderIdFI.children[0] as ValueOfSelector;
        expect(vs).toBeInstanceOf(ValueOfSelector);
        expect(vs.valueType).toBe(ValueOfType.ATTRIBUTE);
      });

      it('should prevent duplicate VALUE ValueSelector', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        MappingActionService.applyValueOfSelector(shipOrderChildren[1] as TargetNodeData);
        MappingActionService.applyValueOfSelector(shipOrderChildren[1] as TargetNodeData);

        const shipOrderFI = tree.children[0] as FieldItem;
        const orderPersonFI = shipOrderFI.children[0] as FieldItem;
        const valueSelectors = orderPersonFI.children.filter((c) => c instanceof ValueOfSelector);
        expect(valueSelectors).toHaveLength(1);
      });
    });

    describe('applyCopyOfSelector()', () => {
      it('should create a standalone copy-of selector', () => {
        expect(tree.children).toHaveLength(0);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        MappingActionService.applyCopyOfSelector(shipOrderChildren[0] as TargetNodeData);

        const shipOrderFI = tree.children[0] as FieldItem;
        const orderIdFI = shipOrderFI.children[0] as FieldItem;
        expect(orderIdFI.children).toHaveLength(1);
        const vs = orderIdFI.children[0] as CopyOfSelector;
        expect(vs).toBeInstanceOf(CopyOfSelector);
      });

      it('should focus the new copy-of selector, not its parent row', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        MappingActionService.applyCopyOfSelector(shipOrderChildren[0] as TargetNodeData);

        const shipOrderFI = tree.children[0] as FieldItem;
        const orderIdFI = shipOrderFI.children[0] as FieldItem;
        const copyOfSelector = orderIdFI.children[0] as CopyOfSelector;
        expect(useDocumentTreeStore.getState().targetXPathInputForFocus).toBe(copyOfSelector.nodePath.toString());
        expect(useDocumentTreeStore.getState().targetXPathInputForFocus).not.toBe(orderIdFI.nodePath.toString());
      });

      it('should allow multiple copy-of selectors', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        MappingActionService.applyCopyOfSelector(shipOrderChildren[1] as TargetNodeData);

        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );
        const orderPersonNodeData = updatedShipOrderChildren.find(
          (c) => c.title === 'OrderPerson',
        ) as FieldItemNodeData;
        MappingActionService.applyCopyOfSelector(orderPersonNodeData);

        const shipOrderFI = tree.children[0] as FieldItem;
        const orderPersonFI = shipOrderFI.children[0] as FieldItem;
        const containerSelectors = orderPersonFI.children.filter((c) => c instanceof CopyOfSelector);
        expect(containerSelectors).toHaveLength(2);
      });
    });

    describe('hasValueOfSelector()', () => {
      it('should return false when no ValueSelector exists', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        expect(MappingActionService.hasValueOfSelector(docChildren[0] as TargetNodeData)).toBe(false);
      });

      it('should return true when VALUE ValueSelector exists', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        MappingActionService.applyValueOfSelector(shipOrderChildren[0] as TargetNodeData);
        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );
        expect(MappingActionService.hasValueOfSelector(updatedShipOrderChildren[0] as TargetNodeData)).toBe(true);
      });

      it('should return false when only a copy-of selector exists', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        MappingActionService.applyCopyOfSelector(shipOrderChildren[0] as TargetNodeData);
        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );
        expect(MappingActionService.hasValueOfSelector(updatedShipOrderChildren[0] as TargetNodeData)).toBe(false);
      });
    });

    describe('getMappingContextMenuItems() copy-of', () => {
      it('should include CopyOfSelector in context menu items', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(
          shipOrderChildren[0] as TargetNodeData,
        );
        const copyOfAction = menuItems.find((item) => item.key === MappingActionKind.CopyOfSelector);
        expect(copyOfAction).toBeDefined();
        expect(copyOfAction!.getLabel(shipOrderChildren[0] as TargetNodeData)).toBe('Add copy selector (copy-of)');
        expect(copyOfAction!.testId).toBe('transformation-actions-copy-of');
      });

      it('should include renamed ValueSelector label in context menu items', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(
          shipOrderChildren[0] as TargetNodeData,
        );
        const valueSelectorAction = menuItems.find((item) => item.key === MappingActionKind.ValueSelector);
        expect(valueSelectorAction).toBeDefined();
        expect(valueSelectorAction!.getLabel(shipOrderChildren[0] as TargetNodeData)).toBe(
          'Add value selector (value-of)',
        );
      });

      it('should disable ValueSelector when value-of already exists but not CopyOfSelector', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        MappingActionService.applyValueOfSelector(shipOrderChildren[0] as TargetNodeData);
        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(
          updatedShipOrderChildren[0] as TargetNodeData,
        );
        const valueSelectorAction = menuItems.find((item) => item.key === MappingActionKind.ValueSelector);
        expect(valueSelectorAction!.isDisabled!(updatedShipOrderChildren[0] as TargetNodeData)).toBe(true);
        // OrderId is a leaf field — copy-of should be disabled for it
        const copyOfAction = menuItems.find((item) => item.key === MappingActionKind.CopyOfSelector);
        expect(copyOfAction!.isDisabled!(updatedShipOrderChildren[0] as TargetNodeData)).toBe(true);
      });

      it('should not disable ValueSelector when only copy-of exists', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        MappingActionService.applyCopyOfSelector(shipOrderChildren[0] as TargetNodeData);
        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(
          updatedShipOrderChildren[0] as TargetNodeData,
        );
        const valueSelectorAction = menuItems.find((item) => item.key === MappingActionKind.ValueSelector);
        expect(valueSelectorAction!.isDisabled!(updatedShipOrderChildren[0] as TargetNodeData)).toBe(false);
      });

      it('should not disable CopyOfSelector for a container field', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        // ShipTo is a container field (index 2: OrderId attr, OrderPerson, ShipTo, ...)
        const shipToNode = shipOrderChildren.find((c) => c.title === 'ShipTo') as TargetNodeData;
        expect(shipToNode).toBeDefined();
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(shipToNode);
        const copyOfAction = menuItems.find((item) => item.key === MappingActionKind.CopyOfSelector);
        expect(copyOfAction).toBeDefined();
        expect(copyOfAction!.isDisabled!(shipToNode)).toBe(false);
      });

      it('should disable CopyOfSelector for a leaf field (no children)', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        // OrderPerson is a leaf string field
        const orderPersonNode = shipOrderChildren.find((c) => c.title === 'OrderPerson') as TargetNodeData;
        expect(orderPersonNode).toBeDefined();
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(orderPersonNode);
        const copyOfAction = menuItems.find((item) => item.key === MappingActionKind.CopyOfSelector);
        expect(copyOfAction).toBeDefined();
        expect(copyOfAction!.isDisabled!(orderPersonNode)).toBe(true);
      });

      it('should hide CopyOfSelector for a JSON target document', () => {
        const jsonTargetDoc = TestUtil.createJSONTargetOrderDoc();
        const jsonTree = new MappingTree(
          jsonTargetDoc.documentType,
          jsonTargetDoc.documentId,
          DocumentDefinitionType.JSON_SCHEMA,
        );
        const jsonTargetDocNode = new TargetDocumentNodeData(jsonTargetDoc, jsonTree);
        const jsonDocChildren = VisualizationService.generateStructuredDocumentChildren(jsonTargetDocNode);
        const jsonShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(jsonDocChildren[0]);
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(
          jsonShipOrderChildren[0] as TargetNodeData,
        );
        const copyOfAction = menuItems.find((item) => item.key === MappingActionKind.CopyOfSelector);
        expect(copyOfAction).toBeUndefined();
      });
    });

    describe('ValueSelector action availability', () => {
      const childrenOf = (row: NodeData) => VisualizationService.generateNonDocumentNodeDataChildren(row);

      const rootRows = (doc: IDocument, mappingTree: MappingTree) =>
        VisualizationService.generateStructuredDocumentChildren(new TargetDocumentNodeData(doc, mappingTree));

      const findRow = (rows: NodeData[], title: string): TargetNodeData => {
        const row = rows.find((r) => r.title === title);
        if (!row) throw new Error(`Row '${title}' not found`);
        return row as TargetNodeData;
      };

      const findFieldRow = (rows: NodeData[], title: string): TargetFieldNodeData => {
        const row = rows.find((r) => r.title === title);
        if (!(row instanceof TargetFieldNodeData)) throw new Error(`Unmapped field row '${title}' not found`);
        return row;
      };

      const findJsonRow = (rows: NodeData[], key: string): TargetFieldNodeData | FieldItemNodeData => {
        const row = rows.find(
          (r) =>
            (r instanceof TargetFieldNodeData || r instanceof FieldItemNodeData) &&
            'key' in r.field &&
            r.field.key === key,
        );
        if (!(row instanceof TargetFieldNodeData || row instanceof FieldItemNodeData)) {
          throw new Error(`JSON row '${key}' not found`);
        }
        return row;
      };

      const findMappingRow = (
        rows: NodeData[],
        type: abstract new (...args: never[]) => MappingItem,
      ): MappingNodeData => {
        const row = rows.find((r) => r instanceof MappingNodeData && r.mapping instanceof type);
        if (!(row instanceof MappingNodeData)) throw new Error('Mapping row not found');
        return row;
      };

      const expectActionAllowed = (row: TargetNodeData, kind: MappingActionKind, allowed: boolean) => {
        expect(MappingActionRegistryService.getAllowedActions(row).includes(kind)).toBe(allowed);
        expect(MappingActionRegistryService.getMappingContextMenuItems(row).some((item) => item.key === kind)).toBe(
          allowed,
        );
      };

      const expectValueSelectorAllowed = (row: TargetNodeData, allowed: boolean) => {
        expectActionAllowed(row, MappingActionKind.ValueSelector, allowed);
      };

      it('should allow ValueSelector for a leaf (no-children) field', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const orderPersonNode = shipOrderChildren.find((c) => c.title === 'OrderPerson') as TargetNodeData;
        expect(orderPersonNode).toBeDefined();
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(orderPersonNode);
        const valueSelectorAction = menuItems.find((item) => item.key === MappingActionKind.ValueSelector);
        expect(valueSelectorAction).toBeDefined();
      });

      it('should allow ValueSelector for an attribute field', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const orderIdNode = shipOrderChildren.find((c) => c.title === 'OrderId') as TargetNodeData;
        expect(orderIdNode).toBeDefined();
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(orderIdNode);
        const valueSelectorAction = menuItems.find((item) => item.key === MappingActionKind.ValueSelector);
        expect(valueSelectorAction).toBeDefined();
      });

      it('should disallow ValueSelector for a container field with element children (XML)', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const shipToNode = shipOrderChildren.find((c) => c.title === 'ShipTo') as TargetNodeData;
        expect(shipToNode).toBeDefined();
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(shipToNode);
        const valueSelectorAction = menuItems.find((item) => item.key === MappingActionKind.ValueSelector);
        expect(valueSelectorAction).toBeUndefined();
      });

      it('should disallow ValueSelector for a container field with element children (XML) via getAllowedActions', () => {
        const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const shipToNode = shipOrderChildren.find((c) => c.title === 'ShipTo') as TargetNodeData;
        expect(shipToNode).toBeDefined();
        expect(MappingActionRegistryService.getAllowedActions(shipToNode)).not.toContain(
          MappingActionKind.ValueSelector,
        );
      });

      it('should disallow ValueSelector for JSON container fields', () => {
        const jsonTargetDoc = TestUtil.createJSONTargetOrderDoc();
        const jsonTree = new MappingTree(
          jsonTargetDoc.documentType,
          jsonTargetDoc.documentId,
          DocumentDefinitionType.JSON_SCHEMA,
        );
        const jsonTargetDocNode = new TargetDocumentNodeData(jsonTargetDoc, jsonTree);
        const jsonDocChildren = VisualizationService.generateStructuredDocumentChildren(jsonTargetDocNode);
        // jsonDocChildren[0].title === 'map' (root JSON object)
        const jsonRootChildren = VisualizationService.generateNonDocumentNodeDataChildren(jsonDocChildren[0]);
        // ShipTo in JSON is 'map [@key = ShipTo]' (a container with children)
        const shipToNode = jsonRootChildren.find((c) => c.title === 'map [@key = ShipTo]') as TargetNodeData;
        expect(shipToNode).toBeDefined();
        expect(MappingActionRegistryService.getAllowedActions(shipToNode)).not.toContain(
          MappingActionKind.ValueSelector,
        );
      });

      it('should allow ValueSelector for JSON leaf fields', () => {
        const jsonTargetDoc = TestUtil.createJSONTargetOrderDoc();
        const jsonTree = new MappingTree(
          jsonTargetDoc.documentType,
          jsonTargetDoc.documentId,
          DocumentDefinitionType.JSON_SCHEMA,
        );
        const jsonTargetDocNode = new TargetDocumentNodeData(jsonTargetDoc, jsonTree);
        const jsonDocChildren = VisualizationService.generateStructuredDocumentChildren(jsonTargetDocNode);
        // jsonDocChildren[0].title === 'map' (root JSON object)
        const jsonRootChildren = VisualizationService.generateNonDocumentNodeDataChildren(jsonDocChildren[0]);
        // OrderPerson in JSON is 'string [@key = OrderPerson]' (leaf field)
        const orderPersonNode = jsonRootChildren.find(
          (c) => c.title === 'string [@key = OrderPerson]',
        ) as TargetNodeData;
        expect(orderPersonNode).toBeDefined();
        expect(MappingActionRegistryService.getAllowedActions(orderPersonNode)).toContain(
          MappingActionKind.ValueSelector,
        );
      });

      it('should allow ValueSelector on unexpanded attribute-only simpleContent rows, before and after expanding them', () => {
        const extensionDoc = TestUtil.createExtensionSimpleDoc();
        const extensionTree = new MappingTree(
          extensionDoc.documentType,
          extensionDoc.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        const productRows = childrenOf(rootRows(extensionDoc, extensionTree)[0]);

        for (const title of ['name', 'price']) {
          const row = findFieldRow(productRows, title);
          expect(row.field.fields).toHaveLength(0);
          expect(row.field.namedTypeFragmentRefs).toHaveLength(1);
          expectValueSelectorAllowed(row, true);
          expect(row.field.fields).toHaveLength(0);
          expect(row.field.namedTypeFragmentRefs).toHaveLength(1);

          childrenOf(row);
          expect(row.field.namedTypeFragmentRefs).toHaveLength(0);
          expectValueSelectorAllowed(row, true);
        }
      });

      it('should judge named-type rows beyond the parse frontier the same before and after expanding them', () => {
        const frontierDoc = TestUtil.createNamedTypesBeyondFrontierDoc();
        const frontierTree = new MappingTree(
          frontierDoc.documentType,
          frontierDoc.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        const customerRows = childrenOf(rootRows(frontierDoc, frontierTree)[0]);
        const detailsRows = childrenOf(findFieldRow(customerRows, 'Details'));
        const expected: [string, boolean][] = [
          ['Address', false],
          ['BillingAddress', false],
          ['Balance', true],
          ['Price', true],
        ];

        for (const [title, allowed] of expected) {
          const row = findFieldRow(detailsRows, title);
          expect(row.field.namedTypeFragmentRefs).toHaveLength(1);
          expectValueSelectorAllowed(row, allowed);
          expect(row.field.namedTypeFragmentRefs).toHaveLength(1);

          childrenOf(row);
          expect(row.field.namedTypeFragmentRefs).toHaveLength(0);
          expectValueSelectorAllowed(row, allowed);
        }
      });

      it('should judge JSON rows by their type', () => {
        const jsonDoc = TestUtil.createFieldsBeyondFrontierJsonDoc();
        const jsonTree = new MappingTree(jsonDoc.documentType, jsonDoc.documentId, DocumentDefinitionType.JSON_SCHEMA);
        const detailsRows = childrenOf(findJsonRow(childrenOf(rootRows(jsonDoc, jsonTree)[0]), 'details'));

        expectValueSelectorAllowed(findJsonRow(detailsRows, 'metadata'), false);
        expectValueSelectorAllowed(findJsonRow(detailsRows, 'tags'), false);
        expectValueSelectorAllowed(findJsonRow(detailsRows, 'code'), true);
        expectValueSelectorAllowed(findJsonRow(detailsRows, 'note'), true);

        const shipOrderJsonDoc = TestUtil.createJSONTargetOrderDoc();
        const shipOrderJsonTree = new MappingTree(
          shipOrderJsonDoc.documentType,
          shipOrderJsonDoc.documentId,
          DocumentDefinitionType.JSON_SCHEMA,
        );
        const shipOrderJsonRows = childrenOf(rootRows(shipOrderJsonDoc, shipOrderJsonTree)[0]);
        expectValueSelectorAllowed(findJsonRow(shipOrderJsonRows, 'Item'), false);
      });

      it('should not offer a second value-of on a container that already holds one, and keep the field deletable', () => {
        MappingSerializerService.deserialize(getShipOrderValueOfInContainerXslt(), targetDoc, tree, paramsMap);
        const shipToRow = childrenOf(rootRows(targetDoc, tree)[0]).find((r) => r.title === 'ShipTo');
        if (!(shipToRow instanceof FieldItemNodeData)) throw new Error('Mapped ShipTo row not found');

        expectValueSelectorAllowed(shipToRow, false);
        expect(MappingActionService.hasValueOfSelector(shipToRow)).toBe(true);
        expect(MappingActionRegistryService.getAllowedActions(shipToRow)).toContain(MappingActionKind.Delete);
      });

      describe('condition rows', () => {
        const shipOrderRows = () => childrenOf(rootRows(targetDoc, tree)[0]);

        it('should judge an inner "if" by the field it sits in', () => {
          MappingActionService.applyInnerIf(findFieldRow(shipOrderRows(), 'ShipTo'));
          MappingActionService.applyInnerIf(findFieldRow(shipOrderRows(), 'OrderPerson'));

          const rows = shipOrderRows();
          expectValueSelectorAllowed(findMappingRow(childrenOf(findRow(rows, 'ShipTo')), IfItem), false);
          expectValueSelectorAllowed(findMappingRow(childrenOf(findRow(rows, 'OrderPerson')), IfItem), true);
        });

        it('should judge "when" and "otherwise" by the field the "choose" sits in', () => {
          const nameRow = findFieldRow(childrenOf(findFieldRow(shipOrderRows(), 'ShipTo')), 'Name');
          MappingActionService.applyChooseWhenOtherwise(nameRow);

          const chooseRow = findMappingRow(childrenOf(findRow(shipOrderRows(), 'ShipTo')), ChooseItem);
          const chooseChildren = childrenOf(chooseRow);
          expectValueSelectorAllowed(findMappingRow(chooseChildren, WhenItem), false);
          expectValueSelectorAllowed(findMappingRow(chooseChildren, OtherwiseItem), false);
        });

        it('should judge an "if" inside a loop by the field the loop writes into', () => {
          MappingActionService.applyForEach(findFieldRow(shipOrderRows(), 'Item'));
          const forEachMappingRow = findMappingRow(shipOrderRows(), ForEachItem);
          MappingActionService.applyIf(findRow(childrenOf(forEachMappingRow), 'Item'));

          const ifRow = findMappingRow(childrenOf(findMappingRow(shipOrderRows(), ForEachItem)), IfItem);
          expectValueSelectorAllowed(ifRow, false);
        });

        it('should disallow ValueSelector on an "if" at the root of a structured document', () => {
          MappingActionService.applyIf(findFieldRow(rootRows(targetDoc, tree), 'ShipOrder'));

          expectValueSelectorAllowed(findMappingRow(rootRows(targetDoc, tree), IfItem), false);
        });

        it('should allow ValueSelector on an "if" at the root of a primitive document', () => {
          const primitiveDoc = new PrimitiveDocument(
            new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
          );
          const primitiveTree = new MappingTree(
            primitiveDoc.documentType,
            primitiveDoc.documentId,
            DocumentDefinitionType.Primitive,
          );
          MappingActionService.applyIf(new TargetDocumentNodeData(primitiveDoc, primitiveTree));

          const primitiveRows = VisualizationService.generatePrimitiveDocumentChildren(
            new TargetDocumentNodeData(primitiveDoc, primitiveTree),
          );
          expectValueSelectorAllowed(findMappingRow(primitiveRows, IfItem), true);
        });

        it('should judge an inner "if" on JSON rows by the field type', () => {
          const jsonDoc = TestUtil.createJSONTargetOrderDoc();
          const jsonTree = new MappingTree(
            jsonDoc.documentType,
            jsonDoc.documentId,
            DocumentDefinitionType.JSON_SCHEMA,
          );
          const jsonRootRows = () => childrenOf(rootRows(jsonDoc, jsonTree)[0]);
          MappingActionService.applyInnerIf(findJsonRow(jsonRootRows(), 'ShipTo'));
          MappingActionService.applyInnerIf(findJsonRow(jsonRootRows(), 'OrderPerson'));

          const rows = jsonRootRows();
          expectValueSelectorAllowed(findMappingRow(childrenOf(findJsonRow(rows, 'ShipTo')), IfItem), false);
          expectValueSelectorAllowed(findMappingRow(childrenOf(findJsonRow(rows, 'OrderPerson')), IfItem), true);
        });
      });

      describe('variables', () => {
        const shipOrderRow = () => findRow(rootRows(targetDoc, tree), 'ShipOrder');

        it('should offer neither ValueSelector nor CopyOfSelector on a variable row', () => {
          const shipOrderItem = MappingActionService.getOrCreateFieldItem(shipOrderRow());
          MappingService.addVariable(shipOrderItem, 'var1', '/ns0:ShipOrder/OrderPerson');

          const variableRow = findMappingRow(childrenOf(shipOrderRow()), VariableItem);
          expectActionAllowed(variableRow, MappingActionKind.ValueSelector, false);
          expectActionAllowed(variableRow, MappingActionKind.CopyOfSelector, false);
        });

        it('should offer neither ValueSelector nor CopyOfSelector on the rows of an imported variable content', () => {
          const shipOrderRows = childrenOf(shipOrderRow());
          const orderPersonField = findFieldRow(shipOrderRows, 'OrderPerson').field;
          const shipToField = findFieldRow(shipOrderRows, 'ShipTo').field;
          const variable = MappingService.addVariable(
            MappingActionService.getOrCreateFieldItem(shipOrderRow()),
            'var1',
          );
          MappingService.createFieldItem(variable, orderPersonField);
          MappingService.createFieldItem(variable, shipToField);
          variable.children.push(new IfItem(variable));

          const variableRows = childrenOf(findMappingRow(childrenOf(shipOrderRow()), VariableItem));
          const rowsInVariable = [
            findRow(variableRows, 'OrderPerson'),
            findFieldRow(childrenOf(findRow(variableRows, 'ShipTo')), 'Name'),
            findMappingRow(variableRows, IfItem),
          ];
          for (const row of rowsInVariable) {
            expectActionAllowed(row, MappingActionKind.ValueSelector, false);
            expectActionAllowed(row, MappingActionKind.CopyOfSelector, false);
          }
        });
      });
    });

    describe('getMappingContextMenuItems() AddField isDisabled', () => {
      function createFieldSubstitutionSetup() {
        const definition = new DocumentDefinition(
          DocumentType.TARGET_BODY,
          DocumentDefinitionType.XML_SCHEMA,
          'FieldSubstitution',
        );
        const document = new XmlSchemaDocument(definition, new XmlSchemaCollection());
        const root = new XmlSchemaField(document, 'Root', false);
        root.type = Types.Container;
        document.fields = [root];

        const containerField = new XmlSchemaField(root, 'Container', false);
        containerField.type = Types.Container;
        root.fields = [containerField];

        return { document, root, containerField };
      }

      it('should disable AddField when all maxOccurs=1 slots are occupied', () => {
        const { document, root, containerField } = createFieldSubstitutionSetup();
        const childA = new XmlSchemaField(containerField, 'ChildA', false);
        childA.type = Types.String;
        childA.maxOccurs = 1;
        const childB = new XmlSchemaField(containerField, 'ChildB', false);
        childB.type = Types.String;
        childB.maxOccurs = 1;
        containerField.fields = [childA, childB];

        const mappingTree = new MappingTree(
          document.documentType,
          document.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        const rootFieldItem = new FieldItem(mappingTree, root);
        mappingTree.children.push(rootFieldItem);
        const fieldItem = new FieldItem(rootFieldItem, containerField);
        fieldItem.isUserCreated = true;
        rootFieldItem.children.push(fieldItem);
        const ifItem = new IfItem(fieldItem);
        ifItem.expression = 'true()';
        fieldItem.children.push(ifItem);
        const mappedChildA = new FieldItem(ifItem, childA);
        mappedChildA.isUserCreated = true;
        ifItem.children.push(mappedChildA);
        const mappedChildB = new FieldItem(ifItem, childB);
        mappedChildB.isUserCreated = true;
        ifItem.children.push(mappedChildB);

        const docNode = new TargetDocumentNodeData(document, mappingTree);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(docNode);
        const rootChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const containerChildren = VisualizationService.generateNonDocumentNodeDataChildren(rootChildren[0]);
        const ifNode = containerChildren.find(
          (c) => c instanceof MappingNodeData && c.mapping instanceof IfItem,
        ) as MappingNodeData;
        expect(ifNode).toBeDefined();

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(ifNode as TargetNodeData);
        const addFieldAction = menuItems.find((item) => item.key === MappingActionKind.AddField);
        expect(addFieldAction).toBeDefined();
        expect(addFieldAction!.isDisabled!(ifNode as TargetNodeData)).toBe(true);
      });

      it('should not disable AddField when slots remain', () => {
        const { document, root, containerField } = createFieldSubstitutionSetup();
        const childA = new XmlSchemaField(containerField, 'ChildA', false);
        childA.type = Types.String;
        childA.maxOccurs = 1;
        const childB = new XmlSchemaField(containerField, 'ChildB', false);
        childB.type = Types.String;
        childB.maxOccurs = 1;
        containerField.fields = [childA, childB];

        const mappingTree = new MappingTree(
          document.documentType,
          document.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        const rootFieldItem = new FieldItem(mappingTree, root);
        mappingTree.children.push(rootFieldItem);
        const fieldItem = new FieldItem(rootFieldItem, containerField);
        fieldItem.isUserCreated = true;
        rootFieldItem.children.push(fieldItem);
        const ifItem = new IfItem(fieldItem);
        ifItem.expression = 'true()';
        fieldItem.children.push(ifItem);
        const mappedChildA = new FieldItem(ifItem, childA);
        mappedChildA.isUserCreated = true;
        ifItem.children.push(mappedChildA);

        const docNode = new TargetDocumentNodeData(document, mappingTree);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(docNode);
        const rootChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const containerChildren = VisualizationService.generateNonDocumentNodeDataChildren(rootChildren[0]);
        const ifNode = containerChildren.find(
          (c) => c instanceof MappingNodeData && c.mapping instanceof IfItem,
        ) as MappingNodeData;
        expect(ifNode).toBeDefined();

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(ifNode as TargetNodeData);
        const addFieldAction = menuItems.find((item) => item.key === MappingActionKind.AddField);
        expect(addFieldAction).toBeDefined();
        expect(addFieldAction!.isDisabled!(ifNode as TargetNodeData)).toBe(false);
      });

      it('should not disable AddField when maxOccurs is unbounded', () => {
        const { document, root, containerField } = createFieldSubstitutionSetup();
        const child = new XmlSchemaField(containerField, 'Child', false);
        child.type = Types.String;
        child.maxOccurs = 'unbounded';
        containerField.fields = [child];

        const mappingTree = new MappingTree(
          document.documentType,
          document.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        const rootFieldItem = new FieldItem(mappingTree, root);
        mappingTree.children.push(rootFieldItem);
        const fieldItem = new FieldItem(rootFieldItem, containerField);
        fieldItem.isUserCreated = true;
        rootFieldItem.children.push(fieldItem);
        const ifItem = new IfItem(fieldItem);
        ifItem.expression = 'true()';
        fieldItem.children.push(ifItem);
        const mappedChild = new FieldItem(ifItem, child);
        mappedChild.isUserCreated = true;
        ifItem.children.push(mappedChild);

        const docNode = new TargetDocumentNodeData(document, mappingTree);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(docNode);
        const rootChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const containerChildren = VisualizationService.generateNonDocumentNodeDataChildren(rootChildren[0]);
        const ifNode = containerChildren.find(
          (c) => c instanceof MappingNodeData && c.mapping instanceof IfItem,
        ) as MappingNodeData;
        expect(ifNode).toBeDefined();

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(ifNode as TargetNodeData);
        const addFieldAction = menuItems.find((item) => item.key === MappingActionKind.AddField);
        expect(addFieldAction).toBeDefined();
        expect(addFieldAction!.isDisabled!(ifNode as TargetNodeData)).toBe(false);
      });

      it('should allow AddField on ForEachItem with FieldItem ancestor', () => {
        const { document, root, containerField } = createFieldSubstitutionSetup();
        const child = new XmlSchemaField(containerField, 'Child', false);
        child.type = Types.String;
        child.maxOccurs = 'unbounded';
        containerField.fields = [child];

        const mappingTree = new MappingTree(
          document.documentType,
          document.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        const rootFieldItem = new FieldItem(mappingTree, root);
        mappingTree.children.push(rootFieldItem);
        const fieldItem = new FieldItem(rootFieldItem, containerField);
        fieldItem.isUserCreated = true;
        rootFieldItem.children.push(fieldItem);
        const forEachItem = new ForEachItem(fieldItem);
        fieldItem.children.push(forEachItem);

        const docNode = new TargetDocumentNodeData(document, mappingTree);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(docNode);
        const rootChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const containerChildren = VisualizationService.generateNonDocumentNodeDataChildren(rootChildren[0]);
        const forEachNode = containerChildren.find(
          (c) => c instanceof MappingNodeData && c.mapping instanceof ForEachItem,
        ) as MappingNodeData;
        expect(forEachNode).toBeDefined();

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(forEachNode as TargetNodeData);
        const addFieldAction = menuItems.find((item) => item.key === MappingActionKind.AddField);
        expect(addFieldAction).toBeDefined();
        expect(addFieldAction!.isDisabled!(forEachNode as TargetNodeData)).toBe(false);
      });

      it('should disable AddField on ForEachItem when no maxOccurs>1 children exist', () => {
        const { document, root, containerField } = createFieldSubstitutionSetup();
        const child = new XmlSchemaField(containerField, 'Child', false);
        child.type = Types.String;
        child.maxOccurs = 1;
        containerField.fields = [child];

        const mappingTree = new MappingTree(
          document.documentType,
          document.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        const rootFieldItem = new FieldItem(mappingTree, root);
        mappingTree.children.push(rootFieldItem);
        const fieldItem = new FieldItem(rootFieldItem, containerField);
        fieldItem.isUserCreated = true;
        rootFieldItem.children.push(fieldItem);
        const forEachItem = new ForEachItem(fieldItem);
        fieldItem.children.push(forEachItem);

        const docNode = new TargetDocumentNodeData(document, mappingTree);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(docNode);
        const rootChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const containerChildren = VisualizationService.generateNonDocumentNodeDataChildren(rootChildren[0]);
        const forEachNode = containerChildren.find(
          (c) => c instanceof MappingNodeData && c.mapping instanceof ForEachItem,
        ) as MappingNodeData;
        expect(forEachNode).toBeDefined();

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(forEachNode as TargetNodeData);
        const addFieldAction = menuItems.find((item) => item.key === MappingActionKind.AddField);
        expect(addFieldAction).toBeDefined();
        expect(addFieldAction!.isDisabled!(forEachNode as TargetNodeData)).toBe(true);
      });

      it('should not disable AddField on ForEachItem when maxOccurs=unbounded children exist', () => {
        const { document, root, containerField } = createFieldSubstitutionSetup();
        const child = new XmlSchemaField(containerField, 'Child', false);
        child.type = Types.String;
        child.maxOccurs = 'unbounded';
        containerField.fields = [child];

        const mappingTree = new MappingTree(
          document.documentType,
          document.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        const rootFieldItem = new FieldItem(mappingTree, root);
        mappingTree.children.push(rootFieldItem);
        const fieldItem = new FieldItem(rootFieldItem, containerField);
        fieldItem.isUserCreated = true;
        rootFieldItem.children.push(fieldItem);
        const forEachItem = new ForEachItem(fieldItem);
        fieldItem.children.push(forEachItem);

        const docNode = new TargetDocumentNodeData(document, mappingTree);
        const docChildren = VisualizationService.generateStructuredDocumentChildren(docNode);
        const rootChildren = VisualizationService.generateNonDocumentNodeDataChildren(docChildren[0]);
        const containerChildren = VisualizationService.generateNonDocumentNodeDataChildren(rootChildren[0]);
        const forEachNode = containerChildren.find(
          (c) => c instanceof MappingNodeData && c.mapping instanceof ForEachItem,
        ) as MappingNodeData;
        expect(forEachNode).toBeDefined();

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(forEachNode as TargetNodeData);
        const addFieldAction = menuItems.find((item) => item.key === MappingActionKind.AddField);
        expect(addFieldAction).toBeDefined();
        expect(addFieldAction!.isDisabled!(forEachNode as TargetNodeData)).toBe(false);
      });
    });

    describe('getExpressionItemForNode()', () => {
      it('should return ValueSelector for primitive target body', () => {
        const primitiveTargetDoc = new PrimitiveDocument(
          new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
        );
        tree = new MappingTree(
          primitiveTargetDoc.documentType,
          primitiveTargetDoc.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        targetDocNode = new TargetDocumentNodeData(primitiveTargetDoc, tree);
        const sourceDocChildren = VisualizationService.generateStructuredDocumentChildren(sourceDocNode);
        const sourceShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(sourceDocChildren[0]);
        MappingActionService.engageMapping(tree, sourceShipOrderChildren[1] as FieldNodeData, targetDocNode);

        const expressionItem = VisualizationService.getExpressionItemForNode(targetDocNode);
        expect(expressionItem?.expression).toBe('/ns0:ShipOrder/ns0:OrderPerson');
      });
    });

    describe('deleteMappingItem()', () => {
      it('should delete primitive target body mapping', () => {
        const primitiveTargetDoc = new PrimitiveDocument(
          new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
        );
        tree = new MappingTree(
          primitiveTargetDoc.documentType,
          primitiveTargetDoc.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        targetDocNode = new TargetDocumentNodeData(primitiveTargetDoc, tree);
        const sourceDocChildren = VisualizationService.generateStructuredDocumentChildren(sourceDocNode);
        const sourceShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(sourceDocChildren[0]);
        MappingActionService.engageMapping(tree, sourceShipOrderChildren[1] as FieldNodeData, targetDocNode);

        MappingActionService.deleteMappingItem(targetDocNode);
        const expressionItem = VisualizationService.getExpressionItemForNode(targetDocNode);
        expect(expressionItem).toBeUndefined();
      });

      it('should delete copy-of added on primitive target body', () => {
        const primitiveTargetDoc = new PrimitiveDocument(
          new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
        );
        tree = new MappingTree(
          primitiveTargetDoc.documentType,
          primitiveTargetDoc.documentId,
          DocumentDefinitionType.Primitive,
        );
        targetDocNode = new TargetDocumentNodeData(primitiveTargetDoc, tree);
        MappingActionService.applyCopyOfSelector(targetDocNode);
        expect(tree.children).toHaveLength(1);
        expect(tree.children[0]).toBeInstanceOf(CopyOfSelector);

        const copyOfNodeData = VisualizationService.generatePrimitiveDocumentChildren(
          targetDocNode,
        )[0] as MappingNodeData;
        expect(copyOfNodeData).toBeInstanceOf(MappingNodeData);
        MappingActionService.deleteMappingItem(copyOfNodeData);
        expect(tree.children).toHaveLength(0);
      });

      it('should report a structural change when a source is dropped onto a copy-of selector', () => {
        const primitiveTargetDoc = new PrimitiveDocument(
          new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
        );
        tree = new MappingTree(
          primitiveTargetDoc.documentType,
          primitiveTargetDoc.documentId,
          DocumentDefinitionType.Primitive,
        );
        targetDocNode = new TargetDocumentNodeData(primitiveTargetDoc, tree);
        MappingActionService.applyCopyOfSelector(targetDocNode);
        const copyOfNodeData = VisualizationService.generatePrimitiveDocumentChildren(
          targetDocNode,
        )[0] as MappingNodeData;
        const sourceDocChildren = VisualizationService.generateStructuredDocumentChildren(sourceDocNode);
        const sourceShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(sourceDocChildren[0]);

        const structural = MappingActionService.engageMapping(
          tree,
          sourceShipOrderChildren[1] as FieldNodeData,
          copyOfNodeData,
        );

        expect(structural).toBe(true);
        expect((tree.children[0] as CopyOfSelector).expression).toBe('/ns0:ShipOrder/ns0:OrderPerson');
      });
    });
  });

  describe('with pre-populated mappings', () => {
    beforeEach(() => {
      MappingSerializerService.deserialize(getShipOrderToShipOrderXslt(), targetDoc, tree, paramsMap);
      targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
    });

    describe('getAllowedActions() if/choose', () => {
      it('should test if or choose is allowed', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        expect(MappingActionRegistryService.getAllowedActions(targetDocNode)).toContain(MappingActionKind.If);
        expect(MappingActionRegistryService.getAllowedActions(targetDocNode)).toContain(MappingActionKind.Choose);
        expect(MappingActionRegistryService.getAllowedActions(targetDocChildren[0] as TargetNodeData)).toContain(
          MappingActionKind.If,
        );
        expect(MappingActionRegistryService.getAllowedActions(targetDocChildren[0] as TargetNodeData)).toContain(
          MappingActionKind.Choose,
        );
        expect(MappingActionRegistryService.getAllowedActions(shipOrderChildren[1] as TargetNodeData)).not.toContain(
          MappingActionKind.If,
        );
        expect(MappingActionRegistryService.getAllowedActions(shipOrderChildren[1] as TargetNodeData)).not.toContain(
          MappingActionKind.Choose,
        );
      });
    });

    describe('deleteMappingItem()', () => {
      it('should delete', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        let shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        expect(shipOrderChildren[1] instanceof MappingNodeData).toBeTruthy();
        MappingActionService.deleteMappingItem(shipOrderChildren[1] as TargetNodeData);

        shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        expect(shipOrderChildren[1] instanceof TargetFieldNodeData).toBeTruthy();
      });
    });

    describe('getAllowedActions()', () => {
      it('should include ContextMenu for appropriate nodes', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        expect(MappingActionRegistryService.getAllowedActions(targetDocNode)).not.toContain(
          MappingActionKind.ContextMenu,
        );
        expect(MappingActionRegistryService.getAllowedActions(targetDocChildren[0] as TargetNodeData)).toContain(
          MappingActionKind.ContextMenu,
        );

        expect(shipOrderChildren).toHaveLength(5);
        const orderIdNode = shipOrderChildren[0] as FieldItemNodeData;
        expect(orderIdNode.title).toBe('OrderId');
        expect(MappingActionRegistryService.getAllowedActions(orderIdNode)).toContain(MappingActionKind.ContextMenu);

        const ifNode = shipOrderChildren[1] as MappingNodeData;
        expect(ifNode.title).toBe('if');
        expect(MappingActionRegistryService.getAllowedActions(ifNode)).toContain(MappingActionKind.ContextMenu);

        const shipToNode = shipOrderChildren[2] as TargetFieldNodeData;
        expect(shipToNode.title).toBe('ShipTo');
        expect(MappingActionRegistryService.getAllowedActions(shipToNode)).toContain(MappingActionKind.ContextMenu);

        const forEachNode = shipOrderChildren[3] as MappingNodeData;
        expect(forEachNode.title).toBe('for-each');
        expect(MappingActionRegistryService.getAllowedActions(forEachNode)).toContain(MappingActionKind.ContextMenu);
        expect(MappingActionRegistryService.getAllowedActions(forEachNode)).toContain(MappingActionKind.Sort);

        expect(shipOrderChildren[4] instanceof AddMappingNodeData).toBeTruthy();
        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        expect(addMappingNode.title).toBe('Item');
        expect(addMappingNode.id).toContain('add-mapping-fx-Item');
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).toContain(MappingActionKind.ForEach);
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).toContain(
          MappingActionKind.ForEachGroup,
        );
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).toContain(MappingActionKind.If);
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).toContain(MappingActionKind.Choose);
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).toContain(MappingActionKind.ContextMenu);
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).not.toContain(
          MappingActionKind.ValueSelector,
        );
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).not.toContain(
          MappingActionKind.CopyOfSelector,
        );
      });

      it('should allow Delete for a field node added via Add Mapping', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        expect(addMappingNode instanceof AddMappingNodeData).toBeTruthy();
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).not.toContain(MappingActionKind.Delete);
        MappingActionService.addMapping(addMappingNode);
        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );

        const addedNode = updatedShipOrderChildren.find(
          (n) => n instanceof FieldItemNodeData && n.title === 'Item',
        ) as FieldItemNodeData;
        expect(addedNode).toBeDefined();
        expect(MappingActionRegistryService.getAllowedActions(addedNode)).toContain(MappingActionKind.Delete);
      });

      it('should keep Delete for an existing value-mapped field node', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const orderIdNode = shipOrderChildren[0] as FieldItemNodeData;
        expect(orderIdNode.title).toBe('OrderId');
        expect(MappingActionRegistryService.getAllowedActions(orderIdNode)).toContain(MappingActionKind.Delete);
      });

      it('should include ContextMenu for primitive TargetDocumentNodeData', () => {
        const primitiveTargetDoc = new PrimitiveDocument(
          new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
        );
        const primitiveTree = new MappingTree(
          primitiveTargetDoc.documentType,
          primitiveTargetDoc.documentId,
          DocumentDefinitionType.Primitive,
        );
        const primitiveDocNode = new TargetDocumentNodeData(primitiveTargetDoc, primitiveTree);
        expect(MappingActionRegistryService.getAllowedActions(primitiveDocNode)).toContain(
          MappingActionKind.ContextMenu,
        );
      });

      it('should allow ContextMenu and ForEachGroupConfig but exclude Sort and ValueSelector for for-each-group nodes', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const itemNode = shipOrderChildren[3] as MappingNodeData;
        expect(itemNode.title).toBe('for-each');

        const forEachChildren = VisualizationService.generateNonDocumentNodeDataChildren(itemNode);
        const fieldInsideForEach = forEachChildren[0] as FieldItemNodeData;
        expect(fieldInsideForEach.title).toBe('Item');
        expect(MappingActionRegistryService.getAllowedActions(fieldInsideForEach)).toContain(
          MappingActionKind.ContextMenu,
        );

        MappingActionService.applyForEachGroup(shipOrderChildren[4] as AddMappingNodeData);

        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );

        const forEachGroupNode = updatedShipOrderChildren[4] as MappingNodeData;
        expect(forEachGroupNode.title).toBe('for-each-group');
        expect(forEachGroupNode.mapping instanceof ForEachGroupItem).toBeTruthy();
        expect(MappingActionRegistryService.getAllowedActions(forEachGroupNode)).toContain(
          MappingActionKind.ContextMenu,
        );
        expect(MappingActionRegistryService.getAllowedActions(forEachGroupNode)).toContain(
          MappingActionKind.ForEachGroupConfig,
        );
        expect(MappingActionRegistryService.getAllowedActions(forEachGroupNode)).not.toContain(MappingActionKind.Sort);
        expect(MappingActionRegistryService.getAllowedActions(forEachGroupNode)).not.toContain(
          MappingActionKind.ValueSelector,
        );

        const forEachGroupChildren = VisualizationService.generateNonDocumentNodeDataChildren(forEachGroupNode);
        const fieldInsideForEachGroup = forEachGroupChildren[0] as FieldItemNodeData;
        expect(fieldInsideForEachGroup.title).toBe('Item');
        expect(MappingActionRegistryService.getAllowedActions(fieldInsideForEachGroup)).toContain(
          MappingActionKind.ContextMenu,
        );
      });

      it('should allow ForEachCurrentGroup for collection fields inside for-each-group', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        MappingActionService.applyForEachGroup(shipOrderChildren[4] as AddMappingNodeData);

        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );

        const forEachGroupNode = updatedShipOrderChildren[4] as MappingNodeData;
        expect(forEachGroupNode.title).toBe('for-each-group');
        const forEachGroupChildren = VisualizationService.generateNonDocumentNodeDataChildren(forEachGroupNode);
        const fieldInsideForEachGroup = forEachGroupChildren[0] as FieldItemNodeData;
        expect(fieldInsideForEachGroup.title).toBe('Item');
        expect(MappingActionRegistryService.getAllowedActions(fieldInsideForEachGroup)).toContain(
          MappingActionKind.ForEachCurrentGroup,
        );
      });

      it('should not allow ForEachCurrentGroup for fields outside for-each-group', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        const itemNode = shipOrderChildren[3] as MappingNodeData;
        const forEachChildren = VisualizationService.generateNonDocumentNodeDataChildren(itemNode);
        const fieldInsideForEach = forEachChildren[0] as FieldItemNodeData;
        expect(fieldInsideForEach.title).toBe('Item');
        expect(MappingActionRegistryService.getAllowedActions(fieldInsideForEach)).not.toContain(
          MappingActionKind.ForEachCurrentGroup,
        );
      });

      it('should not allow ForEachCurrentGroup when already inside for-each current-group()', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        MappingActionService.applyForEachGroup(shipOrderChildren[4] as AddMappingNodeData);

        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        let updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        let updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(updatedDocChildren[0]);
        const forEachGroupNode = updatedShipOrderChildren[4] as MappingNodeData;
        const forEachGroupChildren = VisualizationService.generateNonDocumentNodeDataChildren(forEachGroupNode);
        const fieldInsideGroup = forEachGroupChildren[0] as FieldItemNodeData;

        MappingActionService.applyForEachCurrentGroup(fieldInsideGroup);

        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(updatedDocChildren[0]);
        const forEachGroupNode2 = updatedShipOrderChildren[4] as MappingNodeData;
        const groupChildren2 = VisualizationService.generateNonDocumentNodeDataChildren(forEachGroupNode2);
        const forEachCurrentGroupNode = groupChildren2[0] as MappingNodeData;
        expect(forEachCurrentGroupNode.title).toBe('for-each');
        expect((forEachCurrentGroupNode.mapping as ForEachItem).expression).toBe('current-group()');

        const innerChildren = VisualizationService.generateNonDocumentNodeDataChildren(forEachCurrentGroupNode);
        const fieldInsideCurrentGroup = innerChildren[0] as FieldItemNodeData;
        expect(fieldInsideCurrentGroup.title).toBe('Item');
        expect(MappingActionRegistryService.getAllowedActions(fieldInsideCurrentGroup)).not.toContain(
          MappingActionKind.ForEachCurrentGroup,
        );
      });
    });

    describe('Sort action availability', () => {
      it('should not include Sort for non-ForEach nodes', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        const orderIdNode = shipOrderChildren[0] as FieldItemNodeData;
        expect(MappingActionRegistryService.getAllowedActions(orderIdNode)).not.toContain(MappingActionKind.Sort);

        const ifNode = shipOrderChildren[1] as MappingNodeData;
        expect(MappingActionRegistryService.getAllowedActions(ifNode)).not.toContain(MappingActionKind.Sort);
      });
    });

    describe('ValueSelector action availability', () => {
      it('should disallow ValueSelector on a mapped container row', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const shipToNode = shipOrderChildren.find((c) => c.title === 'ShipTo');
        if (!(shipToNode instanceof FieldItemNodeData)) throw new Error('Mapped ShipTo row not found');

        expect(MappingActionRegistryService.getAllowedActions(shipToNode)).not.toContain(
          MappingActionKind.ValueSelector,
        );
        expect(
          MappingActionRegistryService.getMappingContextMenuItems(shipToNode).some(
            (item) => item.key === MappingActionKind.ValueSelector,
          ),
        ).toBe(false);
      });
    });

    describe('Variable action availability', () => {
      it('should include Variable for container FieldItemNodeData and TargetFieldNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        const shipOrderNode = targetDocChildren[0] as FieldItemNodeData;
        expect(MappingActionRegistryService.getAllowedActions(shipOrderNode)).toContain(MappingActionKind.Variable);

        const shipToNode = shipOrderChildren[2] as TargetFieldNodeData;
        expect(MappingActionRegistryService.getAllowedActions(shipToNode)).toContain(MappingActionKind.Variable);
      });

      it('should not include Variable for TargetDocumentNodeData', () => {
        expect(MappingActionRegistryService.getAllowedActions(targetDocNode)).not.toContain(MappingActionKind.Variable);
      });

      it('should not include Variable for AddMappingNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).not.toContain(
          MappingActionKind.Variable,
        );
      });

      it('should not include Variable for terminal field nodes', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        const orderIdNode = shipOrderChildren[0] as FieldItemNodeData;
        expect(orderIdNode.title).toBe('OrderId');
        expect(MappingActionRegistryService.getAllowedActions(orderIdNode)).not.toContain(MappingActionKind.Variable);
      });

      it('should include Variable for ForEachItem and IfItem MappingNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        const ifNode = shipOrderChildren[1] as MappingNodeData;
        expect(ifNode.title).toBe('if');
        expect(MappingActionRegistryService.getAllowedActions(ifNode)).toContain(MappingActionKind.Variable);

        const forEachNode = shipOrderChildren[3] as MappingNodeData;
        expect(forEachNode.title).toBe('for-each');
        expect(MappingActionRegistryService.getAllowedActions(forEachNode)).toContain(MappingActionKind.Variable);
      });

      it('should not include Variable for VariableNodeData', () => {
        const variable = new VariableItem(tree, 'testVar');
        tree.children.push(variable);
        const variableNode = new VariableNodeData(targetDocNode, variable);
        expect(MappingActionRegistryService.getAllowedActions(variableNode)).not.toContain(MappingActionKind.Variable);
      });

      it('should not include Variable for ValueSelector, ChooseItem, or UnknownMappingItem MappingNodeData', () => {
        const fieldItem = new FieldItem(tree, targetDoc.fields[0]);
        tree.children.push(fieldItem);
        const valueSelector = new ValueOfSelector(fieldItem);
        fieldItem.children.push(valueSelector);
        const valueSelectorNode = new MappingNodeData(targetDocNode, valueSelector);
        expect(MappingActionRegistryService.getAllowedActions(valueSelectorNode)).not.toContain(
          MappingActionKind.Variable,
        );

        const chooseItem = new ChooseItem(fieldItem, targetDoc.fields[0]);
        const chooseNode = new MappingNodeData(targetDocNode, chooseItem);
        expect(MappingActionRegistryService.getAllowedActions(chooseNode)).not.toContain(MappingActionKind.Variable);

        const unknownElement = document.createElementNS('http://www.w3.org/1999/XSL/Transform', 'apply-templates');
        const unknownItem = new UnknownMappingItem(fieldItem, unknownElement);
        fieldItem.children.push(unknownItem);
        const unknownNode = new MappingNodeData(targetDocNode, unknownItem);
        expect(MappingActionRegistryService.getAllowedActions(unknownNode)).not.toContain(MappingActionKind.Variable);
      });
    });

    describe('RenameVariable action availability', () => {
      it('should include RenameVariable only for VariableNodeData', () => {
        const variable = new VariableItem(tree, 'testVar');
        tree.children.push(variable);
        const variableNode = new VariableNodeData(targetDocNode, variable);
        expect(MappingActionRegistryService.getAllowedActions(variableNode)).toContain(
          MappingActionKind.RenameVariable,
        );
      });

      it('should not include RenameVariable for non-variable nodes', () => {
        expect(MappingActionRegistryService.getAllowedActions(targetDocNode)).not.toContain(
          MappingActionKind.RenameVariable,
        );

        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        const orderIdNode = shipOrderChildren[0] as FieldItemNodeData;
        expect(MappingActionRegistryService.getAllowedActions(orderIdNode)).not.toContain(
          MappingActionKind.RenameVariable,
        );

        const ifNode = shipOrderChildren[1] as MappingNodeData;
        expect(MappingActionRegistryService.getAllowedActions(ifNode)).not.toContain(MappingActionKind.RenameVariable);

        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        expect(MappingActionRegistryService.getAllowedActions(addMappingNode)).not.toContain(
          MappingActionKind.RenameVariable,
        );
      });
    });

    describe('addMapping()', () => {
      it('should add an empty mapping', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        expect(shipOrderChildren).toHaveLength(5);

        const shipOrderMappingItem = targetDocNode.mappingTree.children[0];

        expect(shipOrderChildren[4] instanceof AddMappingNodeData).toBeTruthy();
        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        expect(shipOrderMappingItem.children).toHaveLength(4);
        MappingActionService.addMapping(addMappingNode);

        expect(shipOrderMappingItem.children).toHaveLength(5);
        expect(shipOrderMappingItem.children[4] instanceof FieldItem).toBeTruthy();
        const itemItem = shipOrderMappingItem.children[4] as FieldItem;
        expect(itemItem.field.name).toBe('Item');
      });
    });

    describe('getOrCreateParentMapping()', () => {
      it('should return mappingTree for TargetDocumentNodeData', () => {
        const result = MappingActionService.getOrCreateParentMapping(targetDocNode);
        expect(result).toBe(tree);
      });

      it('should return FieldItem for AddMappingNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        const result = MappingActionService.getOrCreateParentMapping(addMappingNode);
        expect(result).toBeDefined();
        expect(result instanceof FieldItem).toBeTruthy();
      });

      it('should return FieldItem for TargetFieldNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const shipToNode = shipOrderChildren[2] as TargetFieldNodeData;
        const result = MappingActionService.getOrCreateParentMapping(shipToNode);
        expect(result).toBeDefined();
      });

      it('should return FieldItem for FieldItemNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const orderIdNode = shipOrderChildren[0] as FieldItemNodeData;
        const result = MappingActionService.getOrCreateParentMapping(orderIdNode);
        expect(result).toBeDefined();
      });

      it('should return mapping for MappingNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const ifNode = shipOrderChildren[1] as MappingNodeData;
        const result = MappingActionService.getOrCreateParentMapping(ifNode);
        expect(result).toBe(ifNode.mapping);
      });
    });

    describe('Variable and RenameVariable action apply callbacks', () => {
      it('Variable apply should call setAddingVariableTo with node path', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderNode = targetDocChildren[0] as FieldItemNodeData;
        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(shipOrderNode);
        const variableAction = menuItems.find((item) => item.key === MappingActionKind.Variable);
        expect(variableAction).toBeDefined();
        expect(variableAction!.getLabel(shipOrderNode)).toBe('Add variable');

        variableAction!.apply(shipOrderNode, { onUpdate: vi.fn(), openModal: vi.fn() });
        expect(useDocumentTreeStore.getState().addingVariableToNodePath).toEqual(shipOrderNode.path.toString());

        useDocumentTreeStore.getState().setAddingVariableTo(null);
      });

      it('RenameVariable apply should call setRenamingVariable with variable id', () => {
        const variable = new VariableItem(tree, 'testVar');
        tree.children.push(variable);
        const variableNode = new VariableNodeData(targetDocNode, variable);

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(variableNode);
        const renameAction = menuItems.find((item) => item.key === MappingActionKind.RenameVariable);
        expect(renameAction).toBeDefined();
        expect(renameAction!.getLabel(variableNode)).toBe('Rename variable');

        renameAction!.apply(variableNode, { onUpdate: vi.fn(), openModal: vi.fn() });
        expect(useDocumentTreeStore.getState().renamingVariableId).toEqual(variable.id);

        useDocumentTreeStore.getState().setRenamingVariable(null);
      });
    });

    describe('Duplicate', () => {
      it('should include Duplicate for IfItem MappingNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const ifNode = shipOrderChildren[1] as MappingNodeData;
        expect(ifNode.title).toBe('if');
        expect(MappingActionRegistryService.getAllowedActions(ifNode)).toContain(MappingActionKind.Duplicate);
      });

      it('should include Duplicate for collection FieldItemNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        MappingActionService.addMapping(addMappingNode);

        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );
        const addedNode = updatedShipOrderChildren.find(
          (n) => n instanceof FieldItemNodeData && n.title === 'Item',
        ) as FieldItemNodeData;
        expect(addedNode).toBeDefined();
        expect(MappingActionRegistryService.getAllowedActions(addedNode)).toContain(MappingActionKind.Duplicate);
      });

      it('should not include Duplicate for non-collection FieldItemNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const orderIdNode = shipOrderChildren[0] as FieldItemNodeData;
        expect(orderIdNode.title).toBe('OrderId');
        expect(MappingActionRegistryService.getAllowedActions(orderIdNode)).not.toContain(MappingActionKind.Duplicate);
      });

      it('should not include Duplicate for non-IfItem MappingNodeData', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const forEachNode = shipOrderChildren[3] as MappingNodeData;
        expect(forEachNode.title).toBe('for-each');
        expect(MappingActionRegistryService.getAllowedActions(forEachNode)).not.toContain(MappingActionKind.Duplicate);
      });

      it('should create a new FieldItem with isUserCreated when duplicating a collection field', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        MappingActionService.addMapping(addMappingNode);

        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );
        const addedNode = updatedShipOrderChildren.find(
          (n) => n instanceof FieldItemNodeData && n.title === 'Item',
        ) as FieldItemNodeData;
        expect(addedNode).toBeDefined();

        const shipOrderMappingItem = targetDocNode.mappingTree.children[0];
        const childCountBefore = shipOrderMappingItem.children.length;

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(addedNode);
        const duplicateAction = menuItems.find((item) => item.key === MappingActionKind.Duplicate);
        expect(duplicateAction).toBeDefined();
        duplicateAction!.apply(addedNode, { onUpdate: vi.fn(), openModal: vi.fn() });

        expect(shipOrderMappingItem.children).toHaveLength(childCountBefore + 1);
        const newChild = shipOrderMappingItem.children[childCountBefore] as FieldItem;
        expect(newChild instanceof FieldItem).toBeTruthy();
        expect(newChild.field.name).toBe('Item');
        expect(newChild.isUserCreated).toBe(true);
      });

      it('should clone IfItem with empty expression when duplicating "if"', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
        const ifNode = shipOrderChildren[1] as MappingNodeData;
        expect(ifNode.title).toBe('if');
        const originalIf = ifNode.mapping as IfItem;
        const originalExpression = originalIf.expression;
        const originalChildCount = originalIf.children.length;
        const parent = originalIf.parent;
        const indexBefore = parent.children.indexOf(originalIf);

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(ifNode);
        const duplicateAction = menuItems.find((item) => item.key === MappingActionKind.Duplicate);
        expect(duplicateAction).toBeDefined();
        duplicateAction!.apply(ifNode, { onUpdate: vi.fn(), openModal: vi.fn() });

        const clonedIf = parent.children[indexBefore + 1] as IfItem;
        expect(clonedIf instanceof IfItem).toBeTruthy();
        expect(clonedIf).not.toBe(originalIf);
        expect(clonedIf.expression).toBe('');
        expect(originalIf.expression).toBe(originalExpression);
        expect(clonedIf.children).toHaveLength(originalChildCount);
        expect(clonedIf.parent).toBe(parent);
      });

      it('should return dynamic label based on node type', () => {
        const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);

        const ifNode = shipOrderChildren[1] as MappingNodeData;
        const ifMenuItems = MappingActionRegistryService.getMappingContextMenuItems(ifNode);
        const ifDuplicateAction = ifMenuItems.find((item) => item.key === MappingActionKind.Duplicate);
        expect(ifDuplicateAction).toBeDefined();
        expect(ifDuplicateAction!.getLabel(ifNode)).toBe('Duplicate "if"');

        const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;
        MappingActionService.addMapping(addMappingNode);
        targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
        const updatedDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
        const updatedShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(
          updatedDocChildren[0],
        );
        const addedNode = updatedShipOrderChildren.find(
          (n) => n instanceof FieldItemNodeData && n.title === 'Item',
        ) as FieldItemNodeData;
        const fieldMenuItems = MappingActionRegistryService.getMappingContextMenuItems(addedNode);
        const fieldDuplicateAction = fieldMenuItems.find((item) => item.key === MappingActionKind.Duplicate);
        expect(fieldDuplicateAction).toBeDefined();
        expect(fieldDuplicateAction!.getLabel(addedNode)).toBe('Duplicate');
      });

      it('should preserve document-level selection after duplicating a wrapper member', () => {
        const substitutionDoc = parseXsdDocument(
          DocumentType.TARGET_BODY,
          'FieldSubstitution.xsd',
          getFieldSubstitutionXsd(),
        );
        const namespaceMap = { ns0: 'http://www.example.com/SUBSTITUTION' };
        const abstractField = findField(substitutionDoc, 'AbstractAnimal');
        expect(abstractField.maxOccurs).toBe('unbounded');
        FieldOverrideService.applyFieldSubstitution(abstractField, 'ns0:Cat', namespaceMap);
        const catField = findField(abstractField, 'Cat');

        const localTree = createTargetTree(substitutionDoc, namespaceMap);
        const parentFieldItem = new FieldItem(localTree, substitutionDoc.fields[0]);
        localTree.children.push(parentFieldItem);
        parentFieldItem.children.push(new FieldItem(parentFieldItem, catField));

        const catNode = rowNamed(documentRows(substitutionDoc, localTree)[0], 'Cat') as TargetNodeData;
        expect(catNode).toBeInstanceOf(FieldItemNodeData);
        expect((catNode as FieldItemNodeData).wrapperField).toBe(abstractField);

        const menuItems = MappingActionRegistryService.getMappingContextMenuItems(catNode);
        const duplicateAction = menuItems.find((item) => item.key === MappingActionKind.Duplicate);
        expect(duplicateAction).toBeDefined();
        duplicateAction!.apply(catNode, { onUpdate: vi.fn(), openModal: vi.fn() });

        expect(abstractField.selectedMemberQName).toBeDefined();
        expect(parentFieldItem.children).toHaveLength(2);
        expect(parentFieldItem.children.every((c) => c instanceof FieldItem && c.field.name === 'Cat')).toBe(true);
      });
    });
  });

  describe('getAllowedActions() delete', () => {
    it('should identify deletable nodes', () => {
      MappingSerializerService.deserialize(getConditionalMappingsToShipOrderXslt(), targetDoc, tree, paramsMap);
      const docData = new TargetDocumentNodeData(targetDoc, tree);

      const fieldNodeData = new FieldItemNodeData(docData, tree.children[0] as FieldItem);
      expect(MappingActionRegistryService.getAllowedActions(fieldNodeData)).not.toContain(MappingActionKind.Delete);

      const forEachNodeData = new MappingNodeData(docData, tree.children[0].children[0] as ForEachItem);
      expect(MappingActionRegistryService.getAllowedActions(forEachNodeData)).toContain(MappingActionKind.Delete);

      const valueSelectorNodeData = new MappingNodeData(
        docData,
        tree.children[0].children[0].children[0] as ValueSelector,
      );
      expect(MappingActionRegistryService.getAllowedActions(valueSelectorNodeData)).toContain(MappingActionKind.Delete);
    });
  });

  describe('getAllowedActions() on unselected wrapper fields', () => {
    const disallowedOnUnselectedWrapperKinds = [
      MappingActionKind.InnerForEach,
      MappingActionKind.InnerForEachGroup,
      MappingActionKind.InnerChoose,
      MappingActionKind.InnerIf,
      MappingActionKind.ValueSelector,
      MappingActionKind.CopyOfSelector,
    ];

    it('should disallow actions on unselected choice field', () => {
      const document = TestUtil.createTargetOrderDoc();
      const mappingTree = new MappingTree(
        document.documentType,
        document.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const docNode = new TargetDocumentNodeData(document, mappingTree);
      const parentField = document.fields[0];

      const choiceField = new XmlSchemaField(parentField, 'testChoice', false);
      choiceField.type = Types.Container;
      choiceField.wrapperKind = 'choice';
      const memberA = new XmlSchemaField(choiceField, 'memberA', false);
      memberA.type = Types.String;
      choiceField.fields = [memberA];
      parentField.fields.push(choiceField);

      const unselectedNode = new TargetChoiceFieldNodeData(docNode, choiceField);
      const allowed = MappingActionRegistryService.getAllowedActions(unselectedNode);
      for (const kind of disallowedOnUnselectedWrapperKinds) {
        expect(allowed).not.toContain(kind);
      }
    });

    it('should allow actions on selected choice field', () => {
      const document = TestUtil.createTargetOrderDoc();
      const mappingTree = new MappingTree(
        document.documentType,
        document.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const docNode = new TargetDocumentNodeData(document, mappingTree);
      const parentField = document.fields[0];

      const choiceField = new XmlSchemaField(parentField, 'testChoice', false);
      choiceField.type = Types.Container;
      choiceField.wrapperKind = 'choice';
      const memberA = new XmlSchemaField(choiceField, 'memberA', false);
      memberA.type = Types.String;
      choiceField.fields = [memberA];
      parentField.fields.push(choiceField);

      const selectedNode = new TargetChoiceFieldNodeData(docNode, memberA);
      selectedNode.choiceField = choiceField;
      const allowed = MappingActionRegistryService.getAllowedActions(selectedNode);
      for (const kind of disallowedOnUnselectedWrapperKinds) {
        expect(allowed).toContain(kind);
      }
    });

    it('should disallow actions on unsubstituted abstract field', () => {
      const document = TestUtil.createTargetOrderDoc();
      const mappingTree = new MappingTree(
        document.documentType,
        document.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const docNode = new TargetDocumentNodeData(document, mappingTree);
      const parentField = document.fields[0];

      const abstractField = new XmlSchemaField(parentField, 'testAbstract', false);
      abstractField.type = Types.Container;
      abstractField.wrapperKind = 'abstract';
      const candidate = new XmlSchemaField(abstractField, 'ConcreteType', false);
      candidate.type = Types.String;
      abstractField.fields = [candidate];
      parentField.fields.push(abstractField);

      const unselectedNode = new TargetAbstractFieldNodeData(docNode, abstractField);
      const allowed = MappingActionRegistryService.getAllowedActions(unselectedNode);
      for (const kind of disallowedOnUnselectedWrapperKinds) {
        expect(allowed).not.toContain(kind);
      }
    });

    it('should allow actions on substituted abstract field', () => {
      const document = TestUtil.createTargetOrderDoc();
      const mappingTree = new MappingTree(
        document.documentType,
        document.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const docNode = new TargetDocumentNodeData(document, mappingTree);
      const parentField = document.fields[0];

      const abstractField = new XmlSchemaField(parentField, 'testAbstract', false);
      abstractField.type = Types.Container;
      abstractField.wrapperKind = 'abstract';
      const candidate = new XmlSchemaField(abstractField, 'ConcreteType', false);
      candidate.type = Types.String;
      abstractField.fields = [candidate];
      parentField.fields.push(abstractField);

      const selectedNode = new TargetAbstractFieldNodeData(docNode, candidate);
      selectedNode.abstractField = abstractField;
      const allowed = MappingActionRegistryService.getAllowedActions(selectedNode);
      for (const kind of disallowedOnUnselectedWrapperKinds) {
        expect(allowed).toContain(kind);
      }
    });

    it('should disallow Variable on unselected choice field', () => {
      const document = TestUtil.createTargetOrderDoc();
      const mappingTree = new MappingTree(
        document.documentType,
        document.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const docNode = new TargetDocumentNodeData(document, mappingTree);
      const parentField = document.fields[0];

      const choiceField = new XmlSchemaField(parentField, 'testChoice', false);
      choiceField.type = Types.Container;
      choiceField.wrapperKind = 'choice';
      const memberA = new XmlSchemaField(choiceField, 'memberA', false);
      memberA.type = Types.String;
      choiceField.fields = [memberA];
      parentField.fields.push(choiceField);

      const unselectedNode = new TargetChoiceFieldNodeData(docNode, choiceField);
      expect(MappingActionRegistryService.getAllowedActions(unselectedNode)).not.toContain(MappingActionKind.Variable);
    });

    it('should disallow Variable on unsubstituted abstract field', () => {
      const document = TestUtil.createTargetOrderDoc();
      const mappingTree = new MappingTree(
        document.documentType,
        document.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const docNode = new TargetDocumentNodeData(document, mappingTree);
      const parentField = document.fields[0];

      const abstractField = new XmlSchemaField(parentField, 'testAbstract', false);
      abstractField.type = Types.Container;
      abstractField.wrapperKind = 'abstract';
      const candidate = new XmlSchemaField(abstractField, 'ConcreteType', false);
      candidate.type = Types.String;
      abstractField.fields = [candidate];
      parentField.fields.push(abstractField);

      const unselectedNode = new TargetAbstractFieldNodeData(docNode, abstractField);
      expect(MappingActionRegistryService.getAllowedActions(unselectedNode)).not.toContain(MappingActionKind.Variable);
    });
  });

  describe('UnknownMappingItem visibility', () => {
    beforeEach(() => {
      MappingSerializerService.deserialize(getUnknownApplyTemplateXslt(), targetDoc, tree, paramsMap);
      targetDocNode = new TargetDocumentNodeData(targetDoc, tree);
    });

    it('should include UnknownMappingNodeData in field children when mapping contains an unrecognized XSL element', () => {
      const shipOrderItem = tree.children[0];
      expect(shipOrderItem.children[0]).toBeInstanceOf(UnknownMappingItem);
      expect((shipOrderItem.children[0] as UnknownMappingItem).name).toBe('unknown');
      expect((shipOrderItem.children[0] as UnknownMappingItem).element.localName).toBe('apply-templates');

      const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
      const shipOrderNode = docChildren[0] as FieldItemNodeData;
      const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(shipOrderNode);

      const unknownNode = shipOrderChildren.find((n) => n instanceof UnknownMappingNodeData) as UnknownMappingNodeData;
      expect(unknownNode).toBeDefined();
      expect(unknownNode.title).toBe('unknown');
      expect(unknownNode.mapping).toBeInstanceOf(UnknownMappingItem);
    });

    it('should mark UnknownMappingNodeData as deletable and disallow condition menu and value selector', () => {
      const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
      const shipOrderNode = docChildren[0] as FieldItemNodeData;
      const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(shipOrderNode);

      const unknownNode = shipOrderChildren.find((n) => n instanceof UnknownMappingNodeData) as UnknownMappingNodeData;
      expect(unknownNode).toBeDefined();
      expect(MappingActionRegistryService.getAllowedActions(unknownNode)).toContain(MappingActionKind.Delete);
      expect(MappingActionRegistryService.getAllowedActions(unknownNode)).not.toContain(MappingActionKind.ContextMenu);
      expect(MappingActionRegistryService.getAllowedActions(unknownNode)).not.toContain(
        MappingActionKind.ValueSelector,
      );
    });

    it('should include UnknownMappingNodeData in children of a primitive target document', () => {
      const primitiveDoc = new PrimitiveDocument(
        new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
      );
      const primitiveTree = new MappingTree(
        DocumentType.TARGET_BODY,
        BODY_DOCUMENT_ID,
        DocumentDefinitionType.Primitive,
      );
      const element = document.createElementNS('http://www.w3.org/1999/XSL/Transform', 'apply-templates');
      element.setAttribute('select', '/ns0:ShipOrder/Item');
      primitiveTree.children.push(new UnknownMappingItem(primitiveTree, element));
      const primitiveDocNode = new TargetDocumentNodeData(primitiveDoc, primitiveTree);

      const children = VisualizationService.generateStructuredDocumentChildren(primitiveDocNode);

      const unknownNode = children.find((n) => n instanceof UnknownMappingNodeData) as UnknownMappingNodeData;
      expect(unknownNode).toBeDefined();
      expect(unknownNode.mapping.element.localName).toBe('apply-templates');
    });
  });

  describe('optional guards', () => {
    let itemFieldItem: FieldItem;

    beforeEach(() => {
      tree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const shipOrderItem = new FieldItem(tree, targetDoc.fields[0]);
      tree.children.push(shipOrderItem);
      const forEachItem = new ForEachItem(shipOrderItem);
      forEachItem.expression = '/ns0:ShipOrder/Item';
      shipOrderItem.children.push(forEachItem);
      itemFieldItem = new FieldItem(forEachItem, childField(targetDoc.fields[0], 'Item'));
      forEachItem.children.push(itemFieldItem);
    });

    function childField(parent: IField, name: string): IField {
      return parent.fields.find((field) => field.name === name)!;
    }

    function addNote(test: string, expression: string) {
      const ifItem = new IfItem(itemFieldItem);
      ifItem.expression = test;
      itemFieldItem.children.push(ifItem);
      const noteFieldItem = new FieldItem(ifItem, childField(itemFieldItem.field, 'Note'));
      ifItem.children.push(noteFieldItem);
      const selector = new ValueOfSelector(noteFieldItem);
      selector.expression = expression;
      noteFieldItem.children.push(selector);
      return { ifItem, noteFieldItem, selector };
    }

    function buildRenderIndex() {
      return TargetRenderService.buildIndex(tree, { sourceParameterMap: paramsMap, sourceBody: sourceDoc });
    }

    function renderForEachNode(renderIndex: TargetRenderIndex) {
      const shipOrderNode = VisualizationService.generateStructuredDocumentChildren(
        new TargetDocumentNodeData(targetDoc, tree, renderIndex),
      )[0];
      return VisualizationService.generateNonDocumentNodeDataChildren(shipOrderNode).find(
        (node) => node instanceof MappingNodeData && node.mapping instanceof ForEachItem,
      ) as MappingNodeData;
    }

    function renderItemChildren(renderIndex: TargetRenderIndex) {
      const itemNode = VisualizationService.generateNonDocumentNodeDataChildren(renderForEachNode(renderIndex))[0];
      return VisualizationService.generateNonDocumentNodeDataChildren(itemNode);
    }

    function findIfNode(nodes: NodeData[]) {
      return nodes.find((node) => node instanceof MappingNodeData && node.mapping instanceof IfItem) as MappingNodeData;
    }

    function findNoteNode(nodes: NodeData[]) {
      return nodes.find((node) => node instanceof FieldItemNodeData && node.field.name === 'Note') as FieldItemNodeData;
    }

    function renderNoteNodeUnderIf(renderIndex: TargetRenderIndex) {
      return findNoteNode(
        VisualizationService.generateNonDocumentNodeDataChildren(findIfNode(renderItemChildren(renderIndex))),
      );
    }

    function setUpAdtIn() {
      const createDocument = (documentType: DocumentType) =>
        XmlSchemaDocumentService.createXmlSchemaDocument(
          new DocumentDefinition(documentType, DocumentDefinitionType.XML_SCHEMA, BODY_DOCUMENT_ID, {
            'ADT_IN.xsd': getAdtInXsd(),
          }),
        ).document!;
      const adtSourceDoc = createDocument(DocumentType.SOURCE_BODY);
      const adtTargetDoc = createDocument(DocumentType.TARGET_BODY);
      const adtTree = new MappingTree(
        adtTargetDoc.documentType,
        adtTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const hl7Item = new FieldItem(adtTree, adtTargetDoc.fields[0]);
      adtTree.children.push(hl7Item);
      const renderHl7Children = () => {
        const renderIndex = TargetRenderService.buildIndex(adtTree, {
          sourceParameterMap: paramsMap,
          sourceBody: adtSourceDoc,
        });
        const hl7Node = VisualizationService.generateStructuredDocumentChildren(
          new TargetDocumentNodeData(adtTargetDoc, adtTree, renderIndex),
        )[0];
        return VisualizationService.generateNonDocumentNodeDataChildren(hl7Node);
      };
      return { adtTree, hl7Item, renderHl7Children };
    }

    function addGuardedPid(hl7Item: FieldItem) {
      const ifItem = new IfItem(hl7Item);
      ifItem.expression = '/HL7/PID';
      hl7Item.children.push(ifItem);
      const pidFieldItem = new FieldItem(ifItem, childField(hl7Item.field, 'PID'));
      ifItem.children.push(pidFieldItem);
      return { ifItem, pidFieldItem };
    }

    function renderPidSelectorNode(hl7Children: NodeData[], selector: ValueSelector) {
      const pidNode = hl7Children.find(
        (node) => node instanceof FieldItemNodeData && node.field.name === 'PID',
      ) as FieldItemNodeData;
      const selectorNode = VisualizationService.generateNonDocumentNodeDataChildren(pidNode).find(
        (node) => node instanceof MappingNodeData && node.mapping === selector,
      ) as MappingNodeData;
      return { pidNode, selectorNode };
    }

    describe('commitExpression()', () => {
      it('should return none when a guarded field commits the path it already had', () => {
        const { ifItem, selector } = addNote('Note', 'Note');
        const renderIndex = buildRenderIndex();
        const noteNode = findNoteNode(renderItemChildren(renderIndex));
        expect(noteNode.autoOptionalIfItem).toBe(ifItem);

        expect(MappingActionService.commitExpression(noteNode, selector)).toBe('none');
        expect(ifItem.expression).toBe('Note');
        expectNoDecisionChange(tree, renderIndex);
      });

      it('should re-sync the guard test when the committed selector is a separate copy-of that reclassifies', () => {
        const { ifItem, noteFieldItem, selector } = addNote('Note', 'Note');
        noteFieldItem.children = [];
        const copyOf = new CopyOfSelector(noteFieldItem);
        copyOf.expression = 'Note';
        noteFieldItem.children.push(copyOf);
        const noteNode = findNoteNode(renderItemChildren(buildRenderIndex()));
        expect(noteNode.autoOptionalIfItem).toBe(ifItem);
        expect(selector.parent).toBe(noteFieldItem);

        MappingService.updateExpression(copyOf, './Note');

        expect(MappingActionService.commitExpression(noteNode, copyOf)).toBe('update');
        expect(ifItem.expression).toBe('./Note');
      });

      it('should return none when a field whose source is required commits the path it already had', () => {
        const { ifItem, selector } = addNote('Title', 'Title');
        const renderIndex = buildRenderIndex();
        const noteNode = renderNoteNodeUnderIf(renderIndex);
        expect(renderIndex.isAbsorbed(ifItem)).toBe(false);

        expect(MappingActionService.commitExpression(noteNode, selector)).toBe('none');
        expect(ifItem.expression).toBe('Title');
        expectNoDecisionChange(tree, renderIndex);
      });

      it('should re-sync the guard test and return update for another simple path to an optional source', () => {
        const { ifItem, selector } = addNote('Note', 'Note');
        const renderIndex = buildRenderIndex();
        const noteNode = findNoteNode(renderItemChildren(renderIndex));

        MappingService.updateExpression(selector, './Note');

        expect(MappingActionService.commitExpression(noteNode, selector)).toBe('update');
        expect(ifItem.expression).toBe('./Note');
        expectNoDecisionChange(tree, renderIndex);
      });

      it.each([
        ['a simple path to a required source', 'Title'],
        ['a path through the collection the for-each iterates', '/ns0:ShipOrder/Item/Note'],
        ['a path that is not simple', "concat(Note, '!')"],
        ['an empty path', ''],
      ])('should leave the guard test unchanged and return structural-update for %s', (_label, expression) => {
        const { ifItem, selector } = addNote('Note', 'Note');
        const renderIndex = buildRenderIndex();
        const noteNode = findNoteNode(renderItemChildren(renderIndex));

        MappingService.updateExpression(selector, expression);

        expect(MappingActionService.commitExpression(noteNode, selector)).toBe('structural-update');
        expect(ifItem.expression).toBe('Note');
        expect(buildRenderIndex().isAbsorbed(ifItem)).toBe(false);
      });

      it('should return structural-update without changing a visible if when the field commits exactly its test', () => {
        const { ifItem, selector } = addNote('Note', 'normalize-space(Note)');
        const renderIndex = buildRenderIndex();
        const noteNode = renderNoteNodeUnderIf(renderIndex);
        expect(renderIndex.isAbsorbed(ifItem)).toBe(false);

        MappingService.updateExpression(selector, 'Note');

        expect(MappingActionService.commitExpression(noteNode, selector)).toBe('structural-update');
        expect(ifItem.expression).toBe('Note');
        expect(buildRenderIndex().isAbsorbed(ifItem)).toBe(true);
      });

      it('should return structural-update when an if row commits a test that its field matches', () => {
        const { ifItem } = addNote("Note != ''", 'Note');
        const renderIndex = buildRenderIndex();
        const ifNode = findIfNode(renderItemChildren(renderIndex));
        expect(ifNode.mapping).toBe(ifItem);

        MappingService.updateExpression(ifItem, 'Note');

        expect(MappingActionService.commitExpression(ifNode, ifItem)).toBe('structural-update');
        expect(buildRenderIndex().isAbsorbed(ifItem)).toBe(true);
      });

      it('should return structural-update when a for-each select change affects a guard in its body', () => {
        const { ifItem } = addNote('Note', 'Note');
        const renderIndex = buildRenderIndex();
        const forEachNode = renderForEachNode(renderIndex);
        const forEachItem = forEachNode.mapping as ForEachItem;
        expect(renderIndex.isAbsorbed(ifItem)).toBe(true);

        MappingService.updateExpression(forEachItem, '/ns0:ShipOrder/ShipTo');

        expect(MappingActionService.commitExpression(forEachNode, forEachItem)).toBe('structural-update');
        expect(ifItem.expression).toBe('Note');
        expect(buildRenderIndex().isAbsorbed(ifItem)).toBe(false);
      });

      it('should never change the test of a visible if', () => {
        const { ifItem, selector } = addNote("Note != ''", 'Note');
        const renderIndex = buildRenderIndex();
        const noteNode = renderNoteNodeUnderIf(renderIndex);

        MappingService.updateExpression(selector, '/ns0:ShipOrder/Item/Note');

        expect(MappingActionService.commitExpression(noteNode, selector)).toBe('none');
        expect(ifItem.expression).toBe("Note != ''");
        expectNoDecisionChange(tree, renderIndex);
      });
    });

    describe('restoreFocusAfterAbsorb()', () => {
      beforeEach(() => {
        useDocumentTreeStore.getState().clearXPathInputFocusRequest();
      });

      function expectNoFocusRequest() {
        const { targetXPathInputForFocus, xPathInputFocusRestoreAfter } = useDocumentTreeStore.getState();
        expect(targetXPathInputForFocus).toBeNull();
        expect(xPathInputFocusRestoreAfter).toBeNull();
      }

      it('should ask the field row that absorbs a committed if to take focus once the tree is rebuilt', () => {
        const { ifItem } = addNote("Note != ''", 'Note');
        const ifNode = findIfNode(renderItemChildren(buildRenderIndex()));
        MappingService.updateExpression(ifItem, 'Note');
        expect(MappingActionService.commitExpression(ifNode, ifItem)).toBe('structural-update');

        MappingActionService.restoreFocusAfterAbsorb(ifNode, ifItem);

        const rebuiltNoteNode = findNoteNode(renderItemChildren(buildRenderIndex()));
        const { targetXPathInputForFocus, xPathInputFocusRestoreAfter } = useDocumentTreeStore.getState();
        expect(rebuiltNoteNode.autoOptionalIfItem).toBe(ifItem);
        expect(targetXPathInputForFocus).toBe(rebuiltNoteNode.mapping.nodePath.toString());
        expect(xPathInputFocusRestoreAfter).toBe(ifNode.renderIndex.generation);
      });

      it('should not ask for focus when the absorbing container is edited in a copy-of row of its own, which may not be mounted', () => {
        const adt = setUpAdtIn();
        const { ifItem, pidFieldItem } = addGuardedPid(adt.hl7Item);
        ifItem.expression = 'exists(/HL7/PID)';
        const copyOf = new CopyOfSelector(pidFieldItem);
        copyOf.expression = '/HL7/PID/node()';
        pidFieldItem.children.push(copyOf);
        const ifNode = adt
          .renderHl7Children()
          .find((node) => node instanceof MappingNodeData && node.mapping === ifItem) as MappingNodeData;
        MappingService.updateExpression(ifItem, '/HL7/PID');

        MappingActionService.restoreFocusAfterAbsorb(ifNode, ifItem);

        const { pidNode } = renderPidSelectorNode(adt.renderHl7Children(), copyOf);
        expect(pidNode.autoOptionalIfItem).toBe(ifItem);
        expectNoFocusRequest();
      });

      it.each([
        ['a test that is not a simple path', "Note != ''", 'Note'],
        ['a test whose source is required', 'Title', 'Title'],
      ])('should not ask for focus for an if row with %s, which stays visible', (_label, test, expression) => {
        const { ifItem } = addNote(test, expression);
        const ifNode = findIfNode(renderItemChildren(buildRenderIndex()));

        MappingActionService.restoreFocusAfterAbsorb(ifNode, ifItem);

        expectNoFocusRequest();
      });

      it('should not ask for focus when the committed expression is not an if, even when its commit absorbs one', () => {
        const { selector } = addNote('Note', 'normalize-space(Note)');
        const noteNode = renderNoteNodeUnderIf(buildRenderIndex());
        MappingService.updateExpression(selector, 'Note');
        expect(MappingActionService.commitExpression(noteNode, selector)).toBe('structural-update');

        MappingActionService.restoreFocusAfterAbsorb(noteNode, selector);

        expectNoFocusRequest();
      });
    });

    describe('deleteMappingItem()', () => {
      it('should remove the guard together with the mapping of a guarded field row', () => {
        const { ifItem } = addNote('Note', 'Note');
        const noteNode = findNoteNode(renderItemChildren(buildRenderIndex()));
        expect(noteNode.autoOptionalIfItem).toBe(ifItem);

        MappingActionService.deleteMappingItem(noteNode);

        expect(itemFieldItem.children).toEqual([]);
      });

      it('should remove the guard together with the emptied field when deleting the copy-of row of a guarded field', () => {
        const adt = setUpAdtIn();
        const { ifItem, pidFieldItem } = addGuardedPid(adt.hl7Item);
        const copyOf = new CopyOfSelector(pidFieldItem);
        copyOf.expression = '/HL7/PID/node()';
        pidFieldItem.children.push(copyOf);
        const { pidNode, selectorNode } = renderPidSelectorNode(adt.renderHl7Children(), copyOf);
        expect(pidNode.autoOptionalIfItem).toBe(ifItem);

        MappingActionService.deleteMappingItem(selectorNode);

        expect(adt.adtTree.children).toEqual([]);
      });

      it('should remove the guard together with the field when deleting a guarded field with an inline value-of', () => {
        const adt = setUpAdtIn();
        const { ifItem, pidFieldItem } = addGuardedPid(adt.hl7Item);
        const valueOf = new ValueOfSelector(pidFieldItem);
        valueOf.expression = '/HL7/PID';
        pidFieldItem.children.push(valueOf);
        const pidNode = adt
          .renderHl7Children()
          .find((node) => node instanceof FieldItemNodeData && node.field.name === 'PID') as FieldItemNodeData;
        expect(pidNode.autoOptionalIfItem).toBe(ifItem);

        MappingActionService.deleteMappingItem(pidNode);

        expect(adt.adtTree.children).toEqual([]);
      });

      it('should delete only the inline value-of of a container that has other content, then the rest', () => {
        const shipOrderItem = tree.children[0] as FieldItem;
        const forEachItem = shipOrderItem.children[0];
        const valueOf = new ValueOfSelector(shipOrderItem);
        valueOf.expression = '/ns0:ShipOrder/OrderId';
        shipOrderItem.children.push(valueOf);
        const shipOrderRow = () => documentRows(targetDoc, tree)[0] as FieldItemNodeData;
        expect(MappingActionService.getDeletableInlineValueOf(shipOrderRow())).toBe(valueOf);

        MappingActionService.deleteMappingItem(shipOrderRow());

        expect(shipOrderItem.children).toEqual([forEachItem]);
        expect(MappingActionService.getDeletableInlineValueOf(shipOrderRow())).toBeUndefined();
      });

      it('should delete only the inline value-of of a nested container, keeping its mapped child', () => {
        const shipOrderItem = tree.children[0] as FieldItem;
        const shipToField = childField(targetDoc.fields[0], 'ShipTo');
        const shipToItem = new FieldItem(shipOrderItem, shipToField);
        shipOrderItem.children.push(shipToItem);
        const valueOf = new ValueOfSelector(shipToItem);
        valueOf.expression = '/ns0:ShipOrder/ShipTo';
        shipToItem.children.push(valueOf);
        const nameItem = new FieldItem(shipToItem, childField(shipToField, 'Name'));
        shipToItem.children.push(nameItem);
        const shipToRow = () => rowNamed(documentRows(targetDoc, tree)[0], 'ShipTo') as FieldItemNodeData;
        expect(MappingActionService.getDeletableInlineValueOf(shipToRow())).toBe(valueOf);

        MappingActionService.deleteMappingItem(shipToRow());

        expect(shipToItem.children).toEqual([nameItem]);
        expect(shipOrderItem.children).toContain(shipToItem);
        expect(MappingActionService.getDeletableInlineValueOf(shipToRow())).toBeUndefined();

        MappingActionService.deleteMappingItem(shipToRow());

        expect(shipOrderItem.children).not.toContain(shipToItem);
      });

      it('should keep a visible guard when deleting only the inline value-of of a guarded container', () => {
        const adt = setUpAdtIn();
        const { ifItem, pidFieldItem } = addGuardedPid(adt.hl7Item);
        const valueOf = new ValueOfSelector(pidFieldItem);
        valueOf.expression = '/HL7/PID';
        pidFieldItem.children.push(valueOf);
        const field01Item = new FieldItem(pidFieldItem, childField(pidFieldItem.field, 'field_01'));
        pidFieldItem.children.push(field01Item);
        const ifRow = adt
          .renderHl7Children()
          .find((node) => node instanceof MappingNodeData && node.mapping === ifItem) as MappingNodeData;
        const pidRow = VisualizationService.generateNonDocumentNodeDataChildren(ifRow).find(
          (node) => node instanceof FieldItemNodeData && node.field.name === 'PID',
        ) as FieldItemNodeData;
        expect(pidRow.autoOptionalIfItem).toBeUndefined();

        MappingActionService.deleteMappingItem(pidRow);

        expect(pidFieldItem.children).toEqual([field01Item]);
        expect(ifItem.children).toEqual([pidFieldItem]);
        expect(adt.hl7Item.children).toEqual([ifItem]);
      });

      it('should keep a guarded field of a for-each body without its guard when deleting its row', () => {
        const adt = setUpAdtIn();
        const forEachItem = new ForEachItem(adt.hl7Item);
        forEachItem.expression = '/HL7/NK1Loop';
        adt.hl7Item.children.push(forEachItem);
        const ifItem = new IfItem(forEachItem);
        ifItem.expression = '/HL7/PID';
        forEachItem.children.push(ifItem);
        const loopFieldItem = new FieldItem(ifItem, childField(adt.hl7Item.field, 'NK1Loop'));
        ifItem.children.push(loopFieldItem);
        const copyOf = new CopyOfSelector(loopFieldItem);
        copyOf.expression = '/HL7/PID';
        loopFieldItem.children.push(copyOf);
        const forEachNode = adt
          .renderHl7Children()
          .find((node) => node instanceof MappingNodeData && node.mapping === forEachItem) as MappingNodeData;
        const loopNode = VisualizationService.generateNonDocumentNodeDataChildren(forEachNode)[0] as FieldItemNodeData;
        expect(loopNode.autoOptionalIfItem).toBe(ifItem);

        MappingActionService.deleteMappingItem(loopNode);

        expect(forEachItem.children).toEqual([loopFieldItem]);
        expect(loopFieldItem.parent).toBe(forEachItem);
        expect(loopFieldItem.children).toEqual([]);
      });

      it('should keep a visible if when deleting the field row under it', () => {
        const { ifItem } = addNote("Note != ''", 'Note');
        const noteNode = renderNoteNodeUnderIf(buildRenderIndex());

        MappingActionService.deleteMappingItem(noteNode);

        expect(itemFieldItem.children).toEqual([ifItem]);
        expect(ifItem.children).toEqual([]);
      });

      it('should do nothing for a row without a mapping', () => {
        const { ifItem } = addNote('Note', 'Note');
        const titleNode = renderItemChildren(buildRenderIndex()).find(
          (node) => node instanceof TargetFieldNodeData && node.field.name === 'Title',
        ) as TargetFieldNodeData;
        expect(titleNode.mapping).toBeUndefined();

        MappingActionService.deleteMappingItem(titleNode);

        expect(itemFieldItem.children).toEqual([ifItem]);
      });
    });

    describe('removeOptionalGuard()', () => {
      it('should leave a guard in place that no longer wraps only the field of the row', () => {
        const { ifItem, noteFieldItem } = addNote('Note', 'Note');
        ifItem.comment = 'Guard comment';
        const noteNode = findNoteNode(renderItemChildren(buildRenderIndex()));
        const titleFieldItem = new FieldItem(ifItem, childField(itemFieldItem.field, 'Title'));
        ifItem.children.push(titleFieldItem);

        expect(MappingActionService.removeOptionalGuard(noteNode)).toBeUndefined();

        expect(itemFieldItem.children).toEqual([ifItem]);
        expect(ifItem.children).toEqual([noteFieldItem, titleFieldItem]);
        expect(noteFieldItem.comment).toBeUndefined();
      });

      it.each<[string, string | undefined, string | undefined, string | undefined]>([
        ['both have one', 'Guard comment', 'Field comment', 'Guard comment\nField comment'],
        ['only the guard has one', 'Guard comment', undefined, 'Guard comment'],
        ['only the field has one', undefined, 'Field comment', 'Field comment'],
        ['neither has one', undefined, undefined, undefined],
      ])(
        'should unwrap the guard and move its comment onto the field, ahead of the field comment, when %s',
        (_label, guardComment, fieldComment, expectedComment) => {
          const { ifItem, noteFieldItem } = addNote('Note', 'Note');
          ifItem.comment = guardComment;
          noteFieldItem.comment = fieldComment;
          const noteNode = findNoteNode(renderItemChildren(buildRenderIndex()));

          expect(MappingActionService.removeOptionalGuard(noteNode)).toBe(noteFieldItem);
          expect(itemFieldItem.children).toEqual([noteFieldItem]);
          expect(noteFieldItem.parent).toBe(itemFieldItem);
          expect(noteFieldItem.comment).toBe(expectedComment);
        },
      );

      it('should leave a visible if in place', () => {
        const { ifItem, noteFieldItem } = addNote("Note != ''", 'Note');
        const noteNode = renderNoteNodeUnderIf(buildRenderIndex());

        expect(MappingActionService.removeOptionalGuard(noteNode)).toBeUndefined();
        expect(noteFieldItem.parent).toBe(ifItem);
        expect(itemFieldItem.children).toEqual([ifItem]);
      });
    });

    describe('"Remove optional guard" action', () => {
      it('should move the guard comment onto the field, ahead of the field comment', () => {
        const { ifItem, noteFieldItem } = addNote('Note', 'Note');
        ifItem.comment = 'Guard comment';
        noteFieldItem.comment = 'Field comment';
        const noteNode = findNoteNode(renderItemChildren(buildRenderIndex()));
        const removeGuardAction = MappingActionRegistryService.getMappingContextMenuItems(noteNode).find(
          (item) => item.key === MappingActionKind.RemoveOptionalGuard,
        );
        const onUpdate = vi.fn();
        expect(removeGuardAction).toBeDefined();

        removeGuardAction?.apply(noteNode, { onUpdate, openModal: vi.fn() });

        expect(onUpdate).toHaveBeenCalledTimes(1);
        expect(itemFieldItem.children).toEqual([noteFieldItem]);
        expect(noteFieldItem.parent).toBe(itemFieldItem);
        expect(noteFieldItem.comment).toBe('Guard comment\nField comment');
      });
    });

    describe('applyIf()', () => {
      it('should turn the guard of a guarded field row into a visible if that tests exists() of its source', () => {
        const { ifItem, noteFieldItem } = addNote('Note', 'Note');
        const noteNode = findNoteNode(renderItemChildren(buildRenderIndex()));
        expect(noteNode.autoOptionalIfItem).toBe(ifItem);

        MappingActionService.applyIf(noteNode);

        expect(itemFieldItem.children).toEqual([ifItem]);
        expect(ifItem.children).toEqual([noteFieldItem]);
        expect(ifItem.expression).toBe('exists(Note)');
        const renderIndex = buildRenderIndex();
        expect(renderIndex.isAbsorbed(ifItem)).toBe(false);
        expect(renderNoteNodeUnderIf(renderIndex).autoOptionalIfItem).toBeUndefined();
      });

      it('should hide the revealed guard again when its test is committed back to the plain path', () => {
        const { ifItem } = addNote('Note', 'Note');
        MappingActionService.applyIf(findNoteNode(renderItemChildren(buildRenderIndex())));
        const ifNode = findIfNode(renderItemChildren(buildRenderIndex()));
        expect(ifNode.mapping).toBe(ifItem);

        MappingService.updateExpression(ifItem, 'Note');

        expect(MappingActionService.commitExpression(ifNode, ifItem)).toBe('structural-update');
        expect(buildRenderIndex().isAbsorbed(ifItem)).toBe(true);
      });
    });

    describe('applyChooseWhenOtherwise()', () => {
      it('should still wrap the field of a row whose guard no longer wraps only it', () => {
        const { ifItem, noteFieldItem } = addNote('Note', 'Note');
        const noteNode = findNoteNode(renderItemChildren(buildRenderIndex()));
        ifItem.children.push(new FieldItem(ifItem, childField(itemFieldItem.field, 'Title')));

        MappingActionService.applyChooseWhenOtherwise(noteNode);

        const chooseItem = ifItem.children[0] as ChooseItem;
        expect(chooseItem).toBeInstanceOf(ChooseItem);
        expect(chooseItem.when[0].expression).toBe('Note');
        expect(chooseItem.when[0].children).toEqual([noteFieldItem]);
      });

      it.each([
        ['with a comment of its own', 'Field comment', 'Guard comment\nField comment'],
        ['without a comment of its own', undefined, 'Guard comment'],
      ])(
        'should turn the guard of a guarded field row %s into the test of the first when',
        (_label, fieldComment, whenFieldComment) => {
          const { ifItem, noteFieldItem } = addNote('Note', 'Note');
          ifItem.comment = 'Guard comment';
          noteFieldItem.comment = fieldComment;
          const noteNode = findNoteNode(renderItemChildren(buildRenderIndex()));
          expect(noteNode.autoOptionalIfItem).toBe(ifItem);

          MappingActionService.applyChooseWhenOtherwise(noteNode);

          const chooseItem = itemFieldItem.children[0] as ChooseItem;
          expect(itemFieldItem.children).toHaveLength(1);
          expect(chooseItem).toBeInstanceOf(ChooseItem);
          expect(chooseItem.field).toBe(noteFieldItem.field);
          expect(chooseItem.when).toHaveLength(1);
          expect(chooseItem.when[0].expression).toBe('Note');
          expect(chooseItem.when[0].children).toEqual([noteFieldItem]);
          expect(noteFieldItem.comment).toBe(whenFieldComment);
          const otherwiseNoteFieldItem = chooseItem.otherwise?.children[0] as FieldItem;
          expect(otherwiseNoteFieldItem).toBeInstanceOf(FieldItem);
          expect(otherwiseNoteFieldItem).not.toBe(noteFieldItem);
          expect(otherwiseNoteFieldItem.field).toBe(noteFieldItem.field);
          expect(otherwiseNoteFieldItem.comment).toBe(fieldComment);
          expect(chooseItem.otherwise?.children).toEqual([otherwiseNoteFieldItem]);
        },
      );
    });

    describe('for-each wraps', () => {
      function addGuardedNk1Loop(hl7Item: FieldItem) {
        const ifItem = new IfItem(hl7Item);
        ifItem.expression = '/HL7/PID';
        hl7Item.children.push(ifItem);
        const loopFieldItem = new FieldItem(ifItem, childField(hl7Item.field, 'NK1Loop'));
        ifItem.children.push(loopFieldItem);
        const copyOf = new CopyOfSelector(loopFieldItem);
        copyOf.expression = '/HL7/PID';
        loopFieldItem.children.push(copyOf);
        return { ifItem, loopFieldItem };
      }

      it.each<[string, (nodeData: FieldItemNodeData) => void, typeof ForEachItem | typeof ForEachGroupItem, string]>([
        [
          'applyForEach',
          (nodeData) => {
            MappingActionService.applyForEach(nodeData);
          },
          ForEachItem,
          '',
        ],
        [
          'applyForEachGroup',
          (nodeData) => {
            MappingActionService.applyForEachGroup(nodeData);
          },
          ForEachGroupItem,
          '',
        ],
        [
          'applyForEachCurrentGroup',
          (nodeData) => {
            MappingActionService.applyForEachCurrentGroup(nodeData);
          },
          ForEachItem,
          'current-group()',
        ],
      ])(
        'should remove the guard of a guarded field row and keep its comment on the field when %s wraps it',
        (_label, applyLoop, loopType, loopExpression) => {
          const adt = setUpAdtIn();
          const { ifItem, loopFieldItem } = addGuardedNk1Loop(adt.hl7Item);
          ifItem.comment = 'Only when the message has next of kin';
          const loopNode = adt
            .renderHl7Children()
            .find((node) => node instanceof FieldItemNodeData && node.mapping === loopFieldItem) as FieldItemNodeData;
          expect(loopNode.autoOptionalIfItem).toBe(ifItem);

          applyLoop(loopNode);

          const loopItem = adt.hl7Item.children[0] as ForEachItem | ForEachGroupItem;
          expect(adt.hl7Item.children).toHaveLength(1);
          expect(loopItem).toBeInstanceOf(loopType);
          expect(loopItem.expression).toBe(loopExpression);
          expect(loopItem.children).toEqual([loopFieldItem]);
          expect(loopFieldItem.parent).toBe(loopItem);
          expect(loopFieldItem.comment).toBe('Only when the message has next of kin');
        },
      );
    });
  });

  describe('ACTION_REGISTRY apply smoke tests', () => {
    it('should successfully apply all context menu actions allowed for AddMappingNodeData', () => {
      MappingSerializerService.deserialize(getShipOrderToShipOrderXslt(), targetDoc, tree, paramsMap);
      targetDocNode = new TargetDocumentNodeData(targetDoc, tree);

      const targetDocChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNode);
      const shipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(targetDocChildren[0]);
      const addMappingNode = shipOrderChildren[4] as AddMappingNodeData;

      const menuItems = MappingActionRegistryService.getMappingContextMenuItems(addMappingNode);
      expect(menuItems.length).toBeGreaterThan(0);

      for (const item of menuItems) {
        const freshTree = new MappingTree(
          targetDoc.documentType,
          targetDoc.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        MappingSerializerService.deserialize(getShipOrderToShipOrderXslt(), targetDoc, freshTree, paramsMap);
        const freshDocNode = new TargetDocumentNodeData(targetDoc, freshTree);
        const freshDocChildren = VisualizationService.generateStructuredDocumentChildren(freshDocNode);
        const freshShipOrderChildren = VisualizationService.generateNonDocumentNodeDataChildren(freshDocChildren[0]);
        const freshAddMappingNode = freshShipOrderChildren[4] as AddMappingNodeData;

        const onUpdate = vi.fn();
        const openModal = vi.fn();
        expect(() => {
          item.apply(freshAddMappingNode, { onUpdate, openModal });
        }).not.toThrow();
      }
    });
  });

  describe('dropping an optional container onto an empty value-of', () => {
    const NS = 'http://camel.apache.org/schema/spring';
    const rootElement = { namespaceUri: NS, name: 'aggregate' };
    const collectIfItems = (item: MappingItem): IfItem[] =>
      item.children.flatMap((c) => [...(c instanceof IfItem ? [c] : []), ...collectIfItems(c)]);

    it('should guard the target with an optional if', () => {
      const sourceDoc = parseXsdDocument(
        DocumentType.SOURCE_BODY,
        'camel-spring.xsd',
        getCamelSpringXsd(),
        rootElement,
      );
      const doc = parseXsdDocument(DocumentType.TARGET_BODY, 'camel-spring.xsd', getCamelSpringXsd(), rootElement);
      const localTree = createTargetTree(doc, { ns0: NS });
      const aggregateItem = new FieldItem(localTree, doc.fields[0]);
      localTree.children.push(aggregateItem);

      const policyRow = () => rowNamed(documentRows(doc, localTree)[0], 'optimisticLockRetryPolicy') as TargetNodeData;
      MappingActionService.applyValueOfSelector(policyRow());
      const sourcePolicyRow = rowNamed(documentRows(sourceDoc)[0], 'optimisticLockRetryPolicy') as FieldNodeData;

      const policyFieldItem = aggregateItem.children.find(
        (c): c is FieldItem => c instanceof FieldItem && c.field.name === 'optimisticLockRetryPolicy',
      )!;
      const valueOf = policyFieldItem.children.find((c): c is ValueOfSelector => c instanceof ValueOfSelector)!;

      const structural = MappingActionService.engageMapping(localTree, sourcePolicyRow, policyRow());

      expect(structural).toBe(true);
      const ifItems = collectIfItems(aggregateItem);
      expect(ifItems).toHaveLength(1);
      expect(ifItems[0].expression).toBe('/ns0:aggregate/ns0:optimisticLockRetryPolicy');
      expect(ifItems[0].children).toEqual([policyFieldItem]);
      expect(policyFieldItem.children).toEqual([valueOf]);
      expect(valueOf.expression).toBe('/ns0:aggregate/ns0:optimisticLockRetryPolicy');
    });
  });

  describe('a repeating member of a non-repeating choice', () => {
    const collectItems = <T extends MappingItem>(
      root: MappingTree | MappingItem,
      type: new (...args: never[]) => T,
    ): T[] =>
      root.children.flatMap((child) => [...(child instanceof type ? [child] : []), ...collectItems(child, type)]);

    const selectItem = (xsdName: string, xsd: string, itemName = 'Item') => {
      const { doc, tree: localTree } = selectFirstChoiceMember(xsdName, xsd);
      const itemRow = () => rowNamed(documentRows(doc, localTree)[0], itemName) as TargetNodeData;
      const wrapItem = () => {
        MappingActionService.applyForEach(itemRow() as TargetFieldNodeData);
      };
      const wrappedItemRow = () => rowNamed(forEachRow(documentRows(doc, localTree)[0]), itemName) as TargetNodeData;
      return { localTree, itemRow, wrapItem, wrappedItemRow };
    };

    const collectionContainerRow = (): NodeData => rowNamed(documentRows(TestUtil.createSourceOrderDoc())[0], 'Item');
    const sameNamespaceCollectionContainerRow = (): NodeData => {
      const doc = parseXsdDocument(
        DocumentType.SOURCE_BODY,
        'ChoiceRepeatingContainerMember.xsd',
        getChoiceRepeatingContainerMemberXsd(),
      );
      return descendantRow(
        documentRows(doc)[0],
        (row) => row instanceof FieldNodeData && row.field.name === 'Item',
        'for Item',
      );
    };

    const collectionChoiceRow = (): NodeData => {
      const doc = parseXsdDocument(
        DocumentType.SOURCE_BODY,
        'ChoiceRepeatingAbstract.xsd',
        getChoiceRepeatingAbstractXsd(),
      );
      const choiceRow = rowWhere(
        rowNamed(documentRows(doc)[0], 'SequenceInRepeatingChoice'),
        (row) => row instanceof ChoiceFieldNodeData,
        'for the choice',
      );
      expect(VisualizationUtilService.isCollectionField(choiceRow)).toBe(true);
      return choiceRow;
    };

    const collectionKeys = [MappingActionKind.ForEach, MappingActionKind.ForEachGroup, MappingActionKind.Duplicate];
    const menuKeys = (node: TargetNodeData) =>
      MappingActionRegistryService.getMappingContextMenuItems(node).map((item) => item.key);

    it('should offer for-each, for-each-group and Duplicate on the selected member', () => {
      const { itemRow } = selectItem('ChoiceRepeatingMember.xsd', getChoiceRepeatingMemberXsd());
      expect(menuKeys(itemRow())).toEqual(expect.arrayContaining(collectionKeys));
    });

    it('should still offer for-each, for-each-group and Duplicate after "Wrap with for-each"', () => {
      const { wrapItem, wrappedItemRow } = selectItem('ChoiceRepeatingMember.xsd', getChoiceRepeatingMemberXsd());
      wrapItem();
      expect(menuKeys(wrappedItemRow())).toEqual(expect.arrayContaining(collectionKeys));
    });

    it('should create one for-each when a collection container is dropped onto the selected member', () => {
      const { localTree, itemRow } = selectItem(
        'ChoiceRepeatingContainerMember.xsd',
        getChoiceRepeatingContainerMemberXsd(),
      );
      MappingActionService.engageMapping(localTree, collectionContainerRow() as FieldNodeData, itemRow());

      expect(collectItems(localTree, ForEachItem)).toHaveLength(1);
    });

    it('should copy a same-name collection container dropped onto the wrapped member', () => {
      const { localTree, wrapItem, wrappedItemRow } = selectItem(
        'ChoiceRepeatingContainerMember.xsd',
        getChoiceRepeatingContainerMemberXsd(),
      );
      wrapItem();
      MappingActionService.engageMapping(localTree, sameNamespaceCollectionContainerRow(), wrappedItemRow());

      const [forEach] = collectItems(localTree, ForEachItem);
      expect(collectItems(localTree, ForEachItem)).toHaveLength(1);
      expect(forEach.children).toContainEqual(expect.any(CopyOfSelector));
      expect(collectItems(localTree, ValueOfSelector)).toEqual([]);
    });

    it('should create child mappings for differently named collection containers inside the wrapped member', () => {
      const targetXsd = getChoiceRepeatingContainerMemberXsd().replace(
        'name="Item" maxOccurs="unbounded"',
        'name="Product" maxOccurs="unbounded"',
      );
      const { localTree, wrapItem, wrappedItemRow } = selectItem(
        'ChoiceRepeatingContainerMember.xsd',
        targetXsd,
        'Product',
      );
      wrapItem();
      MappingActionService.engageMapping(localTree, sameNamespaceCollectionContainerRow(), wrappedItemRow());

      const [forEach] = collectItems(localTree, ForEachItem);
      const product = collectItems(localTree, FieldItem).find((item) => item.field.name === 'Product');
      const name = product?.children.find((child) => child instanceof FieldItem && child.field.name === 'Name');
      expect(collectItems(localTree, ForEachItem)).toHaveLength(1);
      expect(name).toBeInstanceOf(FieldItem);
      expect(name?.children.some((child) => child instanceof ValueOfSelector)).toBe(true);
      expect(forEach.children).toContain(product);
    });

    it('should not duplicate child mappings when the container is dropped again onto the wrapped member', () => {
      const targetXsd = getChoiceRepeatingContainerMemberXsd().replace(
        'name="Item" maxOccurs="unbounded"',
        'name="Product" maxOccurs="unbounded"',
      );
      const { localTree, wrapItem, wrappedItemRow } = selectItem(
        'ChoiceRepeatingContainerMember.xsd',
        targetXsd,
        'Product',
      );
      wrapItem();
      MappingActionService.engageMapping(localTree, sameNamespaceCollectionContainerRow(), wrappedItemRow());
      MappingActionService.engageMapping(localTree, sameNamespaceCollectionContainerRow(), wrappedItemRow());

      expect(collectItems(localTree, FieldItem).filter((item) => item.field.name === 'Name')).toHaveLength(1);
    });

    it('should replace existing child mappings with the copy-of and report a structural change', () => {
      const { localTree, wrapItem, wrappedItemRow } = selectItem(
        'ChoiceRepeatingContainerMember.xsd',
        getChoiceRepeatingContainerMemberXsd(),
      );
      wrapItem();
      const sourceName = rowNamed(sameNamespaceCollectionContainerRow(), 'Name') as FieldNodeData;
      MappingActionService.engageMapping(localTree, sourceName, rowNamed(wrappedItemRow(), 'Name') as TargetNodeData);

      const structural = MappingActionService.engageMapping(
        localTree,
        sameNamespaceCollectionContainerRow(),
        wrappedItemRow(),
      );

      expect(structural).toBe(true);
      const [forEach] = collectItems(localTree, ForEachItem);
      expect(forEach.children).toEqual([expect.any(CopyOfSelector)]);
    });

    it('should keep value-of mapping for a simple field inside an existing for-each', () => {
      const { localTree, wrapItem, wrappedItemRow } = selectItem(
        'ChoiceRepeatingContainerMember.xsd',
        getChoiceRepeatingContainerMemberXsd(),
      );
      wrapItem();
      const sourceName = rowNamed(sameNamespaceCollectionContainerRow(), 'Name') as FieldNodeData;
      const targetName = rowNamed(wrappedItemRow(), 'Name') as TargetNodeData;

      MappingActionService.engageMapping(localTree, sourceName, targetName);

      const name = collectItems(localTree, FieldItem).find((item) => item.field.name === 'Name');
      expect(collectItems(localTree, ForEachItem)).toHaveLength(1);
      expect(name?.children.some((child) => child instanceof ValueOfSelector)).toBe(true);
      expect(name?.children.some((child) => child instanceof CopyOfSelector)).toBe(false);
    });

    it('should create one for-each with a choose when a collection choice is dropped onto the selected member', () => {
      const { localTree, itemRow } = selectItem(
        'ChoiceRepeatingContainerMember.xsd',
        getChoiceRepeatingContainerMemberXsd(),
      );
      MappingActionService.engageMapping(localTree, collectionChoiceRow() as FieldNodeData, itemRow());

      const forEachItems = collectItems(localTree, ForEachItem);
      expect(forEachItems).toHaveLength(1);
      expect(forEachItems[0].children[0]).toBeInstanceOf(ChooseItem);
    });

    it('should nest a for-each with a choose when a collection choice is dropped onto the wrapped member', () => {
      const { localTree, wrapItem, wrappedItemRow } = selectItem(
        'ChoiceRepeatingContainerMember.xsd',
        getChoiceRepeatingContainerMemberXsd(),
      );
      wrapItem();
      MappingActionService.engageMapping(localTree, collectionChoiceRow() as FieldNodeData, wrappedItemRow());

      const [outer, inner] = collectItems(localTree, ForEachItem);
      expect(inner).toBeDefined();
      expect(collectItems(outer, ForEachItem)).toEqual([inner]);
      expect(inner.children[0]).toBeInstanceOf(ChooseItem);
    });

    describe('a member row of a repeating abstract wrapper', () => {
      const loadCatRow = () => {
        const doc = parseXsdDocument(
          DocumentType.TARGET_BODY,
          'ChoiceRepeatingAbstract.xsd',
          getChoiceRepeatingAbstractXsd(),
        );
        const localTree = createTargetTree(doc, { ns0: NS_POC });
        MappingSerializerService.deserialize(getChoiceRepeatingAbstractCatXslt(), doc, localTree, paramsMap);
        const wrapperRow = rowWhere(
          rowNamed(documentRows(doc, localTree)[0], 'AbstractInChoice'),
          (row) => row instanceof TargetAbstractFieldNodeData,
          'for Animal',
        );
        return {
          localTree,
          catRow: rowNamed(wrapperRow, 'Cat') as TargetNodeData,
          dogRow: rowNamed(wrapperRow, 'Dog') as TargetNodeData,
        };
      };

      it('should offer for-each, for-each-group and Duplicate on the member rows', () => {
        const { catRow, dogRow } = loadCatRow();
        expect(menuKeys(catRow)).toEqual(expect.arrayContaining(collectionKeys));
        expect(menuKeys(dogRow)).toEqual(expect.arrayContaining(collectionKeys));
      });

      it('should create a for-each when a collection container is dropped onto it', () => {
        const { localTree, catRow } = loadCatRow();
        MappingActionService.engageMapping(localTree, collectionContainerRow() as FieldNodeData, catRow);

        expect(collectItems(localTree, ForEachItem)).toHaveLength(1);
      });

      it('should create a for-each with a choose inside it when a collection choice is dropped onto it', () => {
        const { localTree, catRow } = loadCatRow();
        MappingActionService.engageMapping(localTree, collectionChoiceRow() as FieldNodeData, catRow);

        const catItem = collectItems(localTree, FieldItem).find((item) => item.field.name === 'Cat');
        const forEach = catItem?.children.find((child) => child instanceof ForEachItem);
        expect(forEach?.children[0]).toBeInstanceOf(ChooseItem);
      });
    });

    it('should duplicate a candidate row under a reverted wrapper field item into that field item', () => {
      const doc = parseXsdDocument(
        DocumentType.TARGET_BODY,
        'ChoiceWithAbstract.xsd',
        getChoiceWithAbstractXsd(),
        NOTIFICATION,
      );
      const shortField = findField(doc, 'Short');
      const abstractMessage = findField(repeatingChoiceOf(shortField), 'AbstractMessage');
      const localTree = createTargetTree(doc, { ns0: NS_CHOICE_ABSTRACT });
      const notificationItem = new FieldItem(localTree, doc.fields[0]);
      localTree.children.push(notificationItem);
      const shortItem = new FieldItem(notificationItem, shortField);
      notificationItem.children.push(shortItem);
      const forEach = new ForEachItem(shortItem);
      shortItem.children.push(forEach);
      const wrapperItem = new FieldItem(forEach, abstractMessage);
      forEach.children.push(wrapperItem);

      const wrapperItemRow = rowWhere(
        forEachRow(rowNamed(documentRows(doc, localTree)[0], 'Short')),
        (row) => row instanceof FieldItemNodeData && row.field === abstractMessage,
        'for the AbstractMessage field item',
      );
      const emailRow = rowNamed(wrapperItemRow, 'Email') as TargetNodeData;
      expect(menuKeys(emailRow)).toContain(MappingActionKind.Duplicate);

      MappingActionService.duplicateFieldNode(emailRow as TargetFieldNodeData);

      const emailItems = collectItems(localTree, FieldItem).filter((item) => item.field.name === 'Email');
      expect(emailItems.length).toBeGreaterThan(0);
      expect(emailItems.every((item) => item.parent === wrapperItem)).toBe(true);
      expect(collectItems(localTree, FieldItem).filter((item) => item.field.wrapperKind !== undefined)).toEqual([
        wrapperItem,
      ]);
    });

    describe('a copy-of row on a repeating field', () => {
      const excludedKeys = [
        MappingActionKind.ForEach,
        MappingActionKind.ForEachGroup,
        MappingActionKind.ForEachCurrentGroup,
        MappingActionKind.Duplicate,
      ];

      it('should offer no collection-gated action on a bare copy-of row', () => {
        const doc = TestUtil.createTargetOrderDoc();
        const localTree = createTargetTree(doc, { ns0: NS_POC });
        const shipOrderItem = new FieldItem(localTree, doc.fields[0]);
        localTree.children.push(shipOrderItem);
        const copyOf = new CopyOfSelector(shipOrderItem);
        copyOf.expression = '/ns0:ShipOrder/Item';
        shipOrderItem.children.push(copyOf);
        const row = rowWhere(
          documentRows(doc, localTree)[0],
          (r) => r instanceof CopyOfFieldNodeData,
          'for the copy-of',
        ) as TargetNodeData;

        expect(VisualizationUtilService.isCollectionField(row)).toBe(true);
        for (const key of excludedKeys) expect(menuKeys(row)).not.toContain(key);
      });

      it('should offer no collection-gated action on a guarded copy-of row', () => {
        const row = createGuardedCsvCopyOfRow();
        expect(VisualizationUtilService.isCollectionField(row)).toBe(true);
        for (const key of excludedKeys) expect(menuKeys(row)).not.toContain(key);
      });
    });

    describe('a source candidate row of an unselected repeating abstract wrapper', () => {
      const sourceDogRow = (): NodeData => {
        const doc = parseXsdDocument(DocumentType.SOURCE_BODY, 'FieldSubstitution.xsd', getFieldSubstitutionXsd());
        const wrapperRow = descendantRow(
          documentRows(doc)[0],
          (row) => VisualizationUtilService.isAbstractField(row) && row.field.name === 'AbstractAnimal',
          'for AbstractAnimal',
        );
        return rowNamed(wrapperRow, 'Dog');
      };

      it('should create a for-each when dropped onto a repeating target container that is not wrapped', () => {
        const [shipOrderRow] = documentRows(targetDoc, tree);
        MappingActionService.engageMapping(
          tree,
          sourceDogRow() as FieldNodeData,
          rowNamed(shipOrderRow, 'Item') as TargetNodeData,
        );

        expect(collectItems(tree, ForEachItem)).toHaveLength(1);
      });

      it('should copy the container when dropped onto a target member already wrapped in a for-each', () => {
        const doc = parseXsdDocument(DocumentType.TARGET_BODY, 'FieldSubstitution.xsd', getFieldSubstitutionXsd());
        const localTree = createTargetTree(doc, { ns0: NS_SUBSTITUTION });
        const zooItem = new FieldItem(localTree, doc.fields[0]);
        localTree.children.push(zooItem);
        const forEach = new ForEachItem(zooItem);
        zooItem.children.push(forEach);
        const dogItem = new FieldItem(forEach, findField(findField(doc, 'AbstractAnimal'), 'Dog'));
        forEach.children.push(dogItem);

        const targetDogRow = rowNamed(forEachRow(documentRows(doc, localTree)[0]), 'Dog') as TargetNodeData;
        MappingActionService.engageMapping(localTree, sourceDogRow() as FieldNodeData, targetDogRow);

        expect(collectItems(localTree, ForEachItem)).toEqual([forEach]);
        expect(collectItems(localTree, CopyOfSelector)).toHaveLength(1);
        expect(collectItems(localTree, ValueOfSelector)).toEqual([]);
      });
    });
  });
});

describe('MappingActionService attribute reference fields', () => {
  const NS = 'urn:ar';
  const createDoc = (documentType: DocumentType) =>
    XmlSchemaDocumentService.createXmlSchemaDocument(
      new DocumentDefinition(
        documentType,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'AttributeRef.xsd': getAttributeRefXsd() },
        { namespaceUri: NS, name: 'Root' },
      ),
    ).document as XmlSchemaDocument;
  const findChild = (nodes: NodeData[], name: string, isAttribute: boolean) =>
    nodes.find(
      (node) => node instanceof FieldNodeData && node.field.name === name && node.field.isAttribute === isAttribute,
    );
  const collectItems = (items: MappingItem[]): MappingItem[] =>
    items.flatMap((item) => [item, ...collectItems(item.children)]);

  const engage = (sourceName: string, sourceIsAttribute: boolean, targetName: string, targetIsAttribute: boolean) => {
    const tree = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, DocumentDefinitionType.XML_SCHEMA);
    const sourceDocNode = new DocumentNodeData(createDoc(DocumentType.SOURCE_BODY));
    const targetDocNode = new TargetDocumentNodeData(createDoc(DocumentType.TARGET_BODY), tree);
    const sourceRoot = VisualizationService.generateStructuredDocumentChildren(sourceDocNode)[0];
    const targetRoot = VisualizationService.generateStructuredDocumentChildren(targetDocNode)[0];
    const source = findChild(
      VisualizationService.generateNonDocumentNodeDataChildren(sourceRoot),
      sourceName,
      sourceIsAttribute,
    );
    const target = findChild(
      VisualizationService.generateNonDocumentNodeDataChildren(targetRoot),
      targetName,
      targetIsAttribute,
    );
    expect(source).toBeDefined();
    expect(target).toBeDefined();

    MappingActionService.engageMapping(tree, source as FieldNodeData, target as TargetNodeData);
    return collectItems(tree.children);
  };

  it('should create a value-of when an attribute-ref source is dropped on a terminal target', () => {
    const items = engage('code', true, 'text', false);

    const selectors = items.filter((item) => item instanceof ValueOfSelector);
    expect(selectors).toHaveLength(1);
    expect((selectors[0] as ValueOfSelector).expression).toContain('@');
    expect((selectors[0] as ValueOfSelector).expression).not.toContain('node()');
    expect(items.some((item) => item instanceof CopyOfSelector)).toBe(false);
  });

  it('should create a value-of when a terminal source is dropped on an attribute-ref target', () => {
    const items = engage('text', false, 'code', true);

    expect(items.filter((item) => item instanceof ValueOfSelector)).toHaveLength(1);
    expect(items.some((item) => item instanceof CopyOfSelector)).toBe(false);
  });
});
