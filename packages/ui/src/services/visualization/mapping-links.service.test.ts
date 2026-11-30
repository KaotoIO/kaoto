import { PARAMETERS_SECTION_ANCHOR, VARIABLES_SECTION_ANCHOR } from '../../models/datamapper/connection-port';
import {
  BaseField,
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
  IField,
} from '../../models/datamapper/document';
import {
  ChooseItem,
  CopyOfSelector,
  FieldItem,
  ForEachItem,
  IfItem,
  MappingTree,
  OtherwiseItem,
  ValueOfSelector,
  VariableItem,
  WhenItem,
} from '../../models/datamapper/mapping';
import { variableNodePath, VARIABLES_DOCUMENT_ID } from '../../models/datamapper/nodepath';
import { MappingLineStyle, TargetDocumentNodeData, TargetRenderIndex } from '../../models/datamapper/visualization';
import { useDocumentTreeStore } from '../../store';
import { mockRandomValues } from '../../stubs';
import {
  getChoiceWithAbstractXsd,
  getContactsXsd,
  getFieldSubstitutionXsd,
  getInvoice850Xsd,
  getJsonBodyToShipOrderXslt,
  getMessage837Xsd,
  getOrgToContactsXslt,
  getOrgXsd,
  getSchemaTestXsd,
  getShipOrderJsonSchema,
  getShipOrderToShipOrderCollectionIndexXslt,
  getShipOrderToShipOrderMultipleForEachXslt,
  getShipOrderToShipOrderXslt,
  getShipOrderWithCurrentXslt,
  getTestDocumentXsd,
  getX12837PDfdlXsd,
  getX12837PXslt,
  getX12850DfdlXsd,
  getX12850ForEachXslt,
  getXmlStubFile,
  TestUtil,
} from '../../stubs/datamapper/data-mapper';
import {
  createElementRefCsvDocument,
  createElementRefSingleRowCsvDocument,
  expectLinksOnRenderedRows,
} from '../../stubs/datamapper/target-render-test-helpers';
import { QName } from '../../xml-schema-ts/QName';
import { DocumentUtilService } from '../document/document-util.service';
import { JsonSchemaDocumentService } from '../document/json-schema/json-schema-document.service';
import { XmlSchemaDocument } from '../document/xml-schema/xml-schema-document.model';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { CopyOfPlacementService } from '../mapping/copy-of-placement.service';
import { MappingService } from '../mapping/mapping.service';
import { MappingSerializerService } from '../mapping/mapping-serializer.service';
import { XPathService } from '../xpath/xpath.service';
import { ValidatedXPathParseResult } from '../xpath/xpath-model';
import { MappingLinksService } from './mapping-links.service';
import { TargetRenderService } from './target-render.service';

describe('MappingLinksService', () => {
  let sourceDoc: XmlSchemaDocument;
  let targetDoc: XmlSchemaDocument;
  let paramsMap: Map<string, IDocument>;
  let tree: MappingTree;

  beforeAll(() => {
    mockRandomValues();
  });

  beforeEach(() => {
    sourceDoc = TestUtil.createSourceOrderDoc();
    targetDoc = TestUtil.createTargetOrderDoc();
    paramsMap = TestUtil.createParameterMap();
    tree = new MappingTree(targetDoc.documentType, targetDoc.documentId, DocumentDefinitionType.XML_SCHEMA);
    MappingSerializerService.deserialize(getShipOrderToShipOrderXslt(), targetDoc, tree, paramsMap);
  });

  const buildRenderIndex = (mappingTree: MappingTree, sourceBody: IDocument) =>
    TargetRenderService.buildIndex(mappingTree, { sourceParameterMap: paramsMap, sourceBody });

  describe('extractMappingLinks()', () => {
    it('should return IMappingLink[]', () => {
      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(11);
      expect(links[0].sourceNodePath).toMatch('OrderId');
      expect(links[0].targetNodePath).toMatch('OrderId');
      expect(links[1].sourceNodePath).toMatch('OrderPerson');
      expect(links[1].targetNodePath).toMatch('/if-');
      expect(links[2].sourceNodePath).toMatch('OrderPerson');
      expect(links[2].targetNodePath).toMatch(/if-.*fx-OrderPerson/);
      expect(links[3].targetNodePath).toMatch('ShipTo');
      expect(links[3].targetNodePath).toMatch('ShipTo');
      expect(links[4].sourceNodePath).toMatch('Item');
      expect(links[4].targetNodePath).toMatch('/for-each');
      expect(links[5].sourceNodePath).toMatch('Title');
      expect(links[5].targetNodePath).toMatch(/for-each-.*fx-Item-.*fx-Title-.*/);
      expect(links[6].sourceNodePath).toMatch('Note');
      expect(links[6].targetNodePath).toMatch(/for-each-.*fx-Item-.*choose-.*when-.*/);
      expect(links[7].sourceNodePath).toMatch('Note');
      expect(links[7].targetNodePath).toMatch(/for-each-.*fx-Item-.*fx-Note-.*/);
      expect(links[8].sourceNodePath).toMatch('Title');
      expect(links[8].targetNodePath).toMatch(/for-each-.*fx-Item-.*choose-.*otherwise-.*fx-Note-.*/);
      expect(links[9].sourceNodePath).toMatch('Quantity');
      expect(links[9].targetNodePath).toMatch(/for-each-.*fx-Item-.*fx-Quantity-.*/);
      expect(links[10].sourceNodePath).toMatch('Price');
      expect(links[10].targetNodePath).toMatch(/for-each-.*fx-Item-.*fx-Price-.*/);
    });

    it('should generate a link per operand of a union expression', () => {
      // Both sides of `|` are real sources. Before union was modelled in the syntaxtree the
      // visitor kept only the first operand, so the second never got a connection line.
      const emptyTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      emptyTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const shipOrder = new FieldItem(emptyTree, targetDoc.fields[0]);
      emptyTree.children.push(shipOrder);
      const orderPerson = new FieldItem(shipOrder, targetDoc.fields[0].fields[1]);
      shipOrder.children.push(orderPerson);
      const selector = new ValueOfSelector(orderPerson);
      selector.expression = '/ns0:ShipOrder/@OrderId | /ns0:ShipOrder/ns0:OrderPerson';
      orderPerson.children.push(selector);

      const links = MappingLinksService.extractMappingLinks(emptyTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);

      expect(links).toHaveLength(2);
      expect(links[0].sourceNodePath).toMatch('OrderId');
      expect(links[1].sourceNodePath).toMatch('OrderPerson');
      expect(links[0].targetNodePath).toMatch('OrderPerson');
      expect(links[1].targetNodePath).toMatch('OrderPerson');
    });

    describe('with a see-through optional guard', () => {
      const createGuardedNoteTree = () => {
        const guardTree = new MappingTree(
          targetDoc.documentType,
          targetDoc.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        guardTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
        const targetRoot = targetDoc.fields[0];
        const targetItem = targetRoot.fields.find((f: IField) => f.name === 'Item')!;
        const targetNote = targetItem.fields.find((f: IField) => f.name === 'Note')!;

        const rootItem = new FieldItem(guardTree, targetRoot);
        guardTree.children.push(rootItem);
        const forEach = new ForEachItem(rootItem);
        forEach.expression = '/ns0:ShipOrder/Item';
        rootItem.children.push(forEach);
        const itemItem = new FieldItem(forEach, targetItem);
        forEach.children.push(itemItem);
        const guard = new IfItem(itemItem);
        guard.expression = 'Note';
        itemItem.children.push(guard);
        const noteItem = new FieldItem(guard, targetNote);
        guard.children.push(noteItem);
        const selector = new ValueOfSelector(noteItem);
        selector.expression = 'Note';
        noteItem.children.push(selector);
        return { guardTree, guard, noteItem, selector };
      };

      it('should draw only one link (not two) for the guarded field', () => {
        // A visible if produces two links — one for the if's own test expression, one for the
        // inner selector. A see-through guard draws only the latter, landing directly on the
        // field's path rather than an invisible `/if-...` segment.
        const { guardTree, guard, noteItem } = createGuardedNoteTree();
        const renderIndex = buildRenderIndex(guardTree, sourceDoc);
        expect(renderIndex.getAbsorbingField(guard)).toBe(noteItem);

        const links = MappingLinksService.extractMappingLinks(guardTree, paramsMap, sourceDoc, renderIndex);
        const noteLinks = links.filter((l) => l.sourceNodePath.includes('Note'));

        expect(noteLinks).toHaveLength(1);
        expect(noteLinks[0].targetNodePath).toMatch('fx-Note');
        expect(noteLinks[0].targetNodePath).not.toMatch('/if-');
      });

      it('should keep lines on rendered rows when the guarded field is edited without a structural refresh', () => {
        const { guardTree, guard, noteItem, selector } = createGuardedNoteTree();
        const renderIndex = buildRenderIndex(guardTree, sourceDoc);
        expect(renderIndex.getAbsorbingField(guard)).toBe(noteItem);

        MappingService.updateExpression(selector, 'Note ');
        const links = MappingLinksService.extractMappingLinks(guardTree, paramsMap, sourceDoc, renderIndex);
        const noteLinks = links.filter((l) => l.sourceNodePath.includes('Note'));

        expect(TargetRenderService.computeSeeThroughField(guard, renderIndex.sourceContext)).toBeUndefined();
        expectLinksOnRenderedRows(links, new TargetDocumentNodeData(targetDoc, guardTree, renderIndex));
        expect(noteLinks).toHaveLength(1);
        expect(noteLinks[0].targetNodePath).toBe(renderIndex.getSnapshotPath(noteItem));
      });

      it('should draw the guard as a visible if with its own line when the render index has no snapshot', () => {
        const { guardTree, guard, noteItem } = createGuardedNoteTree();

        const links = MappingLinksService.extractMappingLinks(guardTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
        const noteLinks = links.filter((l) => l.sourceNodePath.includes('Note'));

        expectLinksOnRenderedRows(links, new TargetDocumentNodeData(targetDoc, guardTree, TargetRenderIndex.EMPTY));
        expect(noteLinks).toHaveLength(2);
        expect(noteLinks[0].targetNodePath).toBe(guard.nodePath.toString());
        expect(noteLinks[1].targetNodePath).toBe(noteItem.nodePath.toString());
      });
    });

    it('should generate mapping links for the cached type fragments field', () => {
      const sourceDefinition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'x12837PDfdl.xsd': getX12837PDfdlXsd() },
      );
      sourceDoc = XmlSchemaDocumentService.createXmlSchemaDocument(sourceDefinition).document!;
      const targetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'message837.xsd': getMessage837Xsd() },
      );
      targetDoc = XmlSchemaDocumentService.createXmlSchemaDocument(targetDefinition).document!;
      tree = new MappingTree(targetDoc.documentType, targetDoc.documentId, DocumentDefinitionType.XML_SCHEMA);
      MappingSerializerService.deserialize(getX12837PXslt(), targetDoc, tree, paramsMap);
      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(14);
      expect(links[0].sourceNodePath).toMatch('fx-GS-02');
      expect(links[0].targetNodePath).toMatch('fx-From');
      expect(links[1].sourceNodePath).toMatch('fx-GS-03');
      expect(links[1].targetNodePath).toMatch('fx-To');
      expect(links[2].sourceNodePath).toMatch('fx-GS-04');
      expect(links[2].targetNodePath).toMatch('fx-Date');
      expect(links[3].sourceNodePath).toMatch('fx-GS-05');
      expect(links[3].targetNodePath).toMatch('fx-Time');
      expect(links[4].sourceNodePath).toMatch('fx-Loop2000');
      expect(links[4].targetNodePath).toMatch('for-each');
      expect(links[5].sourceNodePath).toMatch('fx-CLM-01');
      expect(links[5].targetNodePath).toMatch('fx-SubmitterId');
      expect(links[6].sourceNodePath).toMatch('fx-CLM-02');
      expect(links[6].targetNodePath).toMatch('fx-MonetaryAmount');
      expect(links[7].sourceNodePath).toMatch('fx-C023-01');
      expect(links[7].targetNodePath).toMatch('fx-FacilityCodeValue');
      expect(links[8].sourceNodePath).toMatch('fx-C023-02');
      expect(links[8].targetNodePath).toMatch('fx-FacilityCodeQualifier');
      expect(links[9].sourceNodePath).toMatch('fx-C023-03');
      expect(links[9].targetNodePath).toMatch('fx-ClaimFrequencyTypeCode');
      expect(links[10].sourceNodePath).toMatch('fx-CLM-06');
      expect(links[10].targetNodePath).toMatch('fx-YesNoConditionOrResponseCodeFile');
      expect(links[11].sourceNodePath).toMatch('fx-CLM-07');
      expect(links[11].targetNodePath).toMatch('fx-ProviderAcceptAssignmentCode');
      expect(links[12].sourceNodePath).toMatch('fx-CLM-08');
      expect(links[12].targetNodePath).toMatch('fx-YesNoConditionOrResponseCodeBenefits');
      expect(links[13].sourceNodePath).toMatch('fx-CLM-09');
      expect(links[13].targetNodePath).toMatch('fx-ReleaseOfInformationCode');
    });

    it('should not generate mapping link from the source body root', () => {
      const sourceDefinition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'x12850Dfdl.xsd': getX12850DfdlXsd() },
      );
      sourceDoc = XmlSchemaDocumentService.createXmlSchemaDocument(sourceDefinition).document!;
      const targetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'invoice850.xsd': getInvoice850Xsd() },
      );
      targetDoc = XmlSchemaDocumentService.createXmlSchemaDocument(targetDefinition).document!;
      tree = new MappingTree(targetDoc.documentType, targetDoc.documentId, DocumentDefinitionType.XML_SCHEMA);
      MappingSerializerService.deserialize(getX12850ForEachXslt(), targetDoc, tree, paramsMap);
      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links.find((l) => l.sourceNodePath === 'sourceBody:X12-850.dfdl.xsd://')).toBeUndefined();
    });

    it('should generate mapping links for multiple for-each on a same target collection', () => {
      MappingSerializerService.deserialize(getShipOrderToShipOrderMultipleForEachXslt(), targetDoc, tree, paramsMap);
      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(10);
    });

    it('should generate mapping links for multiple field item on a same target collection', () => {
      MappingSerializerService.deserialize(getShipOrderToShipOrderCollectionIndexXslt(), targetDoc, tree, paramsMap);
      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(8);
    });

    it('should generate mapping links for JSON documents', () => {
      const jsonTargetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.JSON_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'shipOrder.json': getShipOrderJsonSchema() },
      );
      const jsonTargetDoc = JsonSchemaDocumentService.createJsonSchemaDocument(jsonTargetDefinition).document!;
      tree = new MappingTree(jsonTargetDoc.documentType, jsonTargetDoc.documentId, DocumentDefinitionType.JSON_SCHEMA);
      MappingSerializerService.deserialize(getShipOrderToShipOrderXslt(), jsonTargetDoc, tree, paramsMap);
    });

    it('should generate mapping links for JSON source body', () => {
      const jsonSourceDoc = TestUtil.createJSONSourceBodyOrderDoc();
      expect(jsonSourceDoc.getReferenceId({})).toBe('');

      const emptyParamsMap = new Map<string, IDocument>();
      tree = new MappingTree(targetDoc.documentType, targetDoc.documentId, DocumentDefinitionType.XML_SCHEMA);
      MappingSerializerService.deserialize(getJsonBodyToShipOrderXslt(), targetDoc, tree, emptyParamsMap);
      const links = MappingLinksService.extractMappingLinks(
        tree,
        emptyParamsMap,
        jsonSourceDoc,
        TargetRenderIndex.EMPTY,
      );
      expect(links.length).toBeGreaterThan(0);
      expect(links.some((l) => l.sourceNodePath.includes('OrderPerson'))).toBe(true);
    });

    it('should generate mapping links for parent references', () => {
      const orgSourceDefinition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'org.xsd': getOrgXsd() },
      );
      const orgSourceResult = XmlSchemaDocumentService.createXmlSchemaDocument(orgSourceDefinition);
      expect(orgSourceResult.validationStatus).toBe('success');
      const orgSourceDoc = orgSourceResult.document!;
      const contactsTargetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'contacts.xsd': getContactsXsd() },
      );
      const contactsResult = XmlSchemaDocumentService.createXmlSchemaDocument(contactsTargetDefinition);
      expect(contactsResult.validationStatus).toBe('success');
      const contactsTargetDoc = contactsResult.document!;

      tree = new MappingTree(
        contactsTargetDoc.documentType,
        contactsTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      MappingSerializerService.deserialize(getOrgToContactsXslt(), contactsTargetDoc, tree, paramsMap);

      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, orgSourceDoc, TargetRenderIndex.EMPTY);

      expect(links.length).toBeGreaterThan(0);

      const orgNameLink = links.find(
        (link) => link.sourceNodePath.includes('Name') && link.targetNodePath.includes('OrgName'),
      );
      expect(orgNameLink).toBeDefined();

      const personNameLink = links.find(
        (link) => link.sourceNodePath.includes('Name') && link.targetNodePath.includes('PersonName'),
      );
      expect(personNameLink).toBeDefined();

      const emailLink = links.find(
        (link) => link.sourceNodePath.includes('Email') && link.targetNodePath.includes('Email'),
      );
      expect(emailLink).toBeDefined();
    });

    it('should generate mapping links for current() expressions', () => {
      tree = new MappingTree(targetDoc.documentType, targetDoc.documentId, DocumentDefinitionType.XML_SCHEMA);
      MappingSerializerService.deserialize(getShipOrderWithCurrentXslt(), targetDoc, tree, paramsMap);

      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);

      expect(links).toHaveLength(7);
      expect(links[0].sourceNodePath).toMatch('OrderPerson');
      expect(links[0].targetNodePath).toMatch('OrderPerson');
      expect(links[1].sourceNodePath).toMatch('ShipTo');
      expect(links[1].targetNodePath).toMatch('ShipTo');
      expect(links[2].sourceNodePath).toMatch('Item');
      expect(links[2].targetNodePath).toMatch('/for-each');
      expect(links[3].sourceNodePath).toMatch('Title');
      expect(links[3].targetNodePath).toMatch(/for-each-.*fx-Item-.*fx-Title-.*/);
      expect(links[4].sourceNodePath).toMatch('OrderPerson');
      expect(links[4].targetNodePath).toMatch(/for-each-.*fx-Item-.*fx-Note-.*/);
      expect(links[5].sourceNodePath).toMatch('Quantity');
      expect(links[5].targetNodePath).toMatch(/for-each-.*fx-Item-.*fx-Quantity-.*/);
      expect(links[6].sourceNodePath).toMatch('Price');
      expect(links[6].targetNodePath).toMatch(/for-each-.*fx-Item-.*fx-Price-.*/);
    });

    it('should draw the line from a source field starting with _, not from the field without it', () => {
      const underscoreXsd = { 'UnderscoreNames.xsd': getXmlStubFile('UnderscoreNames.xsd') };
      const underscoreSource = XmlSchemaDocumentService.createXmlSchemaDocument(
        new DocumentDefinition(
          DocumentType.SOURCE_BODY,
          DocumentDefinitionType.XML_SCHEMA,
          BODY_DOCUMENT_ID,
          underscoreXsd,
        ),
      ).document!;
      const underscoreTarget = XmlSchemaDocumentService.createXmlSchemaDocument(
        new DocumentDefinition(
          DocumentType.TARGET_BODY,
          DocumentDefinitionType.XML_SCHEMA,
          BODY_DOCUMENT_ID,
          underscoreXsd,
        ),
      ).document!;
      const underscoreTree = new MappingTree(
        underscoreTarget.documentType,
        underscoreTarget.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const rootItem = new FieldItem(underscoreTree, underscoreTarget.fields[0]);
      underscoreTree.children.push(rootItem);
      const targetId = new FieldItem(rootItem, underscoreTarget.fields[0].fields.find((f) => f.name === '_id')!);
      rootItem.children.push(targetId);
      const selector = new ValueOfSelector(targetId);
      selector.expression = '/Root/_id';
      targetId.children.push(selector);

      const links = MappingLinksService.extractMappingLinks(
        underscoreTree,
        new Map(),
        underscoreSource,
        TargetRenderIndex.EMPTY,
      );

      expect(links).toHaveLength(1);
      expect(links[0].sourceNodePath).toMatch(/fx-_id-/);
    });
  });

  describe('isInSelectedMapping()', () => {
    it('should detect selected mapping', () => {
      const orderIdPath = 'sourceBody:Body://fx-ShipOrder-1234/fx-OrderId-1234';
      const shipToNamePath = 'sourceBody:Body://fx-ShipOrder-1234/fx-ShipTo-1234/fx-Name-1234';

      // Set selected node in store
      const store = useDocumentTreeStore.getState();
      store.setSelectedNode(orderIdPath, true);

      const links = MappingLinksService.extractMappingLinks(
        tree,
        paramsMap,
        sourceDoc,
        TargetRenderIndex.EMPTY,
        orderIdPath,
        true,
      );
      expect(MappingLinksService.isNodeInSelectedMapping(links, orderIdPath)).toBeTruthy();
      expect(MappingLinksService.isNodeInSelectedMapping(links, shipToNamePath)).toBeFalsy();

      // Clean up
      store.clearSelection();
    });

    it('should select links by target node path when selectedNodeIsSource is false', () => {
      const allLinks = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const firstTargetPath = allLinks[0].targetNodePath;

      const links = MappingLinksService.extractMappingLinks(
        tree,
        paramsMap,
        sourceDoc,
        TargetRenderIndex.EMPTY,
        firstTargetPath,
        false,
      );
      const selectedLinks = links.filter((l) => l.isSelected);

      expect(selectedLinks.length).toBeGreaterThan(0);
      expect(selectedLinks.every((l) => l.targetNodePath === firstTargetPath)).toBeTruthy();
    });
  });

  describe('choice wrapper target paths', () => {
    it('should include choice wrapper segments in target paths for fields inside choice', () => {
      const targetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'schemaTest.xsd': getSchemaTestXsd() },
      );
      const choiceTargetDoc = XmlSchemaDocumentService.createXmlSchemaDocument(targetDefinition).document!;
      const choiceTree = new MappingTree(
        choiceTargetDoc.documentType,
        choiceTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );

      const rootField = choiceTargetDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(rootField);
      const personField = rootField.fields.find((f: IField) => f.name === 'person')!;
      DocumentUtilService.resolveTypeFragment(personField);
      const outerChoiceField = personField.fields.find((f: IField) => f.wrapperKind === 'choice')!;
      const innerChoiceField = outerChoiceField.fields.find((f: IField) => f.wrapperKind === 'choice')!;
      const emailField = innerChoiceField.fields.find((f: IField) => f.name === 'email')!;

      outerChoiceField.id = 'outer-choice';
      innerChoiceField.id = 'inner-choice';

      choiceTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const rootItem = new FieldItem(choiceTree, rootField);
      choiceTree.children.push(rootItem);
      const personItem = new FieldItem(rootItem, personField);
      rootItem.children.push(personItem);
      const emailItem = new FieldItem(personItem, emailField);
      personItem.children.push(emailItem);
      const valueSelector = new ValueOfSelector(emailItem);
      valueSelector.expression = '/ns0:ShipOrder/ns0:OrderPerson';
      emailItem.children.push(valueSelector);

      const links = MappingLinksService.extractMappingLinks(choiceTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(1);
      expect(links[0].targetNodePath).toBe(
        `targetBody:Body://${rootItem.id}/${personItem.id}/outer-choice/inner-choice/${emailItem.id}`,
      );
      expect(emailItem.nodePath.toString()).not.toContain('outer-choice');
    });

    it('should exclude selected choice wrapper segments from target paths', () => {
      const targetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'schemaTest.xsd': getSchemaTestXsd() },
      );
      const choiceTargetDoc = XmlSchemaDocumentService.createXmlSchemaDocument(targetDefinition).document!;
      const choiceTree = new MappingTree(
        choiceTargetDoc.documentType,
        choiceTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );

      const rootField = choiceTargetDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(rootField);
      const personField = rootField.fields.find((f: IField) => f.name === 'person')!;
      DocumentUtilService.resolveTypeFragment(personField);
      const outerChoiceField = personField.fields.find((f: IField) => f.wrapperKind === 'choice')!;
      const innerChoiceField = outerChoiceField.fields.find((f: IField) => f.wrapperKind === 'choice')!;
      const emailField = innerChoiceField.fields.find((f: IField) => f.name === 'email')!;

      outerChoiceField.id = 'outer-choice';
      innerChoiceField.id = 'inner-choice';
      outerChoiceField.selectedMemberIndex = 0;
      innerChoiceField.selectedMemberIndex = 0;

      choiceTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const rootItem = new FieldItem(choiceTree, rootField);
      choiceTree.children.push(rootItem);
      const personItem = new FieldItem(rootItem, personField);
      rootItem.children.push(personItem);
      const emailItem = new FieldItem(personItem, emailField);
      personItem.children.push(emailItem);
      const valueSelector = new ValueOfSelector(emailItem);
      valueSelector.expression = '/ns0:ShipOrder/ns0:OrderPerson';
      emailItem.children.push(valueSelector);

      const links = MappingLinksService.extractMappingLinks(choiceTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(1);
      expect(links[0].targetNodePath).toBe(`targetBody:Body://${rootItem.id}/${personItem.id}/${emailField.id}`);
    });

    it('should only include unselected choice wrapper segments when mixed', () => {
      const targetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'schemaTest.xsd': getSchemaTestXsd() },
      );
      const choiceTargetDoc = XmlSchemaDocumentService.createXmlSchemaDocument(targetDefinition).document!;
      const choiceTree = new MappingTree(
        choiceTargetDoc.documentType,
        choiceTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );

      const rootField = choiceTargetDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(rootField);
      const personField = rootField.fields.find((f: IField) => f.name === 'person')!;
      DocumentUtilService.resolveTypeFragment(personField);
      const outerChoiceField = personField.fields.find((f: IField) => f.wrapperKind === 'choice')!;
      const innerChoiceField = outerChoiceField.fields.find((f: IField) => f.wrapperKind === 'choice')!;
      const emailField = innerChoiceField.fields.find((f: IField) => f.name === 'email')!;

      outerChoiceField.id = 'outer-choice';
      innerChoiceField.id = 'inner-choice';
      outerChoiceField.selectedMemberIndex = 0;

      choiceTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const rootItem = new FieldItem(choiceTree, rootField);
      choiceTree.children.push(rootItem);
      const personItem = new FieldItem(rootItem, personField);
      rootItem.children.push(personItem);
      const emailItem = new FieldItem(personItem, emailField);
      personItem.children.push(emailItem);
      const valueSelector = new ValueOfSelector(emailItem);
      valueSelector.expression = '/ns0:ShipOrder/ns0:OrderPerson';
      emailItem.children.push(valueSelector);

      const links = MappingLinksService.extractMappingLinks(choiceTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(1);
      expect(links[0].targetNodePath).toBe(
        `targetBody:Body://${rootItem.id}/${personItem.id}/inner-choice/${emailItem.id}`,
      );
    });

    it('should not include inner wrapper segments for fields inside per-instance unbounded choice-with-abstract', () => {
      const targetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'ChoiceWithAbstract.xsd': getChoiceWithAbstractXsd() },
      );
      targetDefinition.rootElementChoice = {
        namespaceUri: 'http://www.example.com/CHOICE_ABSTRACT',
        name: 'Notification',
      };
      const choiceAbsDoc = XmlSchemaDocumentService.createXmlSchemaDocument(targetDefinition).document!;

      const rootField = choiceAbsDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(rootField);
      const largeField = rootField.fields.find((f: IField) => f.name === 'Large')!;
      DocumentUtilService.resolveTypeFragment(largeField);
      const unboundedChoiceField = largeField.fields.find(
        (f: IField) => f.wrapperKind === 'choice' && f.maxOccurs !== 1,
      )!;
      const abstractField = unboundedChoiceField.fields.find((f: IField) => f.wrapperKind === 'abstract')!;
      const emailField = abstractField.fields.find((f: IField) => f.name === 'Email')!;
      DocumentUtilService.resolveTypeFragment(emailField);
      const subjectField = emailField.fields.find((f: IField) => f.name === 'subject')!;

      const choiceAbsTree = new MappingTree(
        choiceAbsDoc.documentType,
        choiceAbsDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      choiceAbsTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const rootItem = new FieldItem(choiceAbsTree, rootField);
      choiceAbsTree.children.push(rootItem);
      const largeItem = new FieldItem(rootItem, largeField);
      rootItem.children.push(largeItem);
      const emailItem = new FieldItem(largeItem, emailField);
      largeItem.children.push(emailItem);
      const subjectItem = new FieldItem(emailItem, subjectField);
      emailItem.children.push(subjectItem);
      const valueSelector = new ValueOfSelector(subjectItem);
      valueSelector.expression = '/ns0:ShipOrder/ns0:OrderPerson';
      subjectItem.children.push(valueSelector);

      const links = MappingLinksService.extractMappingLinks(
        choiceAbsTree,
        paramsMap,
        sourceDoc,
        TargetRenderIndex.EMPTY,
      );
      expect(links).toHaveLength(1);
      expect(links[0].targetNodePath).toBe(
        `targetBody:Body://${rootItem.id}/${largeItem.id}/${emailItem.id}/${subjectItem.id}`,
      );
      expect(links[0].targetNodePath).not.toContain(abstractField.id);
      expect(links[0].targetNodePath).not.toContain(unboundedChoiceField.id);
    });

    it('should include the sequence wrapper segment for a field mapped inside a selected sequence-in-choice branch (#3802)', () => {
      // Regression: selecting a sequence branch of a choice must not change how mapping links
      // for its children resolve. The sequence's own field.id is a real intermediate segment
      // (it renders as its own node, unlike a selected choice/abstract member which is replaced
      // by its selection), and the mapped field itself must use its own FieldItem id — not its
      // schema field id — otherwise the link points at a path with no matching rendered node.
      const targetDefinition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'testDocument.xsd': getTestDocumentXsd() },
      );
      const seqTargetDoc = XmlSchemaDocumentService.createXmlSchemaDocument(targetDefinition).document!;
      const seqTree = new MappingTree(
        seqTargetDoc.documentType,
        seqTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );

      const rootField = seqTargetDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(rootField);
      const seqInChoiceField = rootField.fields.find((f: IField) => f.name === 'SequenceInChoiceElement')!;
      DocumentUtilService.resolveTypeFragment(seqInChoiceField);
      const choiceField = seqInChoiceField.fields.find((f: IField) => f.wrapperKind === 'choice')!;
      const sequenceField = choiceField.fields.find((f: IField) => f.wrapperKind === 'sequence')!;
      const keyField = sequenceField.fields.find((f: IField) => f.name === 'key')!;

      choiceField.selectedMemberIndex = choiceField.fields.indexOf(sequenceField);

      seqTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const rootItem = new FieldItem(seqTree, rootField);
      seqTree.children.push(rootItem);
      const seqInChoiceItem = new FieldItem(rootItem, seqInChoiceField);
      rootItem.children.push(seqInChoiceItem);
      // The mapping tree has no counterpart for the sequence compositor — key's FieldItem is a
      // direct child of seqInChoiceItem, matching MappingActionService.getOrCreateFieldItem.
      const keyItem = new FieldItem(seqInChoiceItem, keyField);
      seqInChoiceItem.children.push(keyItem);
      const valueSelector = new ValueOfSelector(keyItem);
      valueSelector.expression = '/ns0:ShipOrder/ns0:OrderPerson';
      keyItem.children.push(valueSelector);

      const links = MappingLinksService.extractMappingLinks(seqTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(1);
      expect(links[0].targetNodePath).toBe(
        `targetBody:Body://${rootItem.id}/${seqInChoiceItem.id}/${sequenceField.id}/${keyItem.id}`,
      );
    });
  });

  describe('abstract field mapping paths', () => {
    const NS_SUBSTITUTION = 'http://www.example.com/SUBSTITUTION';

    const createZooDoc = (docType: DocumentType) => {
      const definition = new DocumentDefinition(docType, DocumentDefinitionType.XML_SCHEMA, BODY_DOCUMENT_ID, {
        'FieldSubstitution.xsd': getFieldSubstitutionXsd(),
      });
      definition.rootElementChoice = { namespaceUri: NS_SUBSTITUTION, name: 'Zoo' };
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      const document = result.document!;
      const zooField = document.fields[0];
      const abstractAnimalField = zooField.fields.find(
        (f: IField) => f.wrapperKind === 'abstract' && f.name === 'AbstractAnimal',
      )!;
      abstractAnimalField.selectedMemberQName = new QName(NS_SUBSTITUTION, 'Cat');
      const catField = abstractAnimalField.fields.find((f: IField) => f.name === 'Cat')!;
      DocumentUtilService.resolveTypeFragment(catField);
      const indoorField = catField.fields.find((f: IField) => f.name === 'indoor')!;
      return { document, zooField, abstractAnimalField, catField, indoorField };
    };

    it('should exclude selected abstract wrapper segments from source paths', () => {
      const { document: zooDoc, abstractAnimalField, catField, indoorField } = createZooDoc(DocumentType.SOURCE_BODY);

      const abstractTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      abstractTree.namespaceMap = { ns0: NS_SUBSTITUTION };

      const targetRootField = targetDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(targetRootField);
      const orderIdField = targetRootField.fields.find((f: IField) => f.name === 'OrderId')!;
      const rootItem = new FieldItem(abstractTree, targetRootField);
      abstractTree.children.push(rootItem);
      const orderIdItem = new FieldItem(rootItem, orderIdField);
      rootItem.children.push(orderIdItem);
      const valueSelector = new ValueOfSelector(orderIdItem);
      valueSelector.expression = '/ns0:Zoo/ns0:Cat/ns0:indoor';
      orderIdItem.children.push(valueSelector);

      const links = MappingLinksService.extractMappingLinks(abstractTree, paramsMap, zooDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(1);
      expect(links[0].sourceNodePath).toContain(catField.id);
      expect(links[0].sourceNodePath).toContain(indoorField.id);
      expect(links[0].sourceNodePath).not.toContain(abstractAnimalField.id);
    });

    it('should exclude selected abstract wrapper segments from target paths', () => {
      const {
        document: zooTargetDoc,
        zooField,
        abstractAnimalField,
        catField,
        indoorField,
      } = createZooDoc(DocumentType.TARGET_BODY);

      const zooTree = new MappingTree(
        zooTargetDoc.documentType,
        zooTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      zooTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const rootItem = new FieldItem(zooTree, zooField);
      zooTree.children.push(rootItem);
      const catItem = new FieldItem(rootItem, catField);
      rootItem.children.push(catItem);
      const indoorItem = new FieldItem(catItem, indoorField);
      catItem.children.push(indoorItem);
      const valueSelector = new ValueOfSelector(indoorItem);
      valueSelector.expression = '/ns0:ShipOrder/ns0:OrderPerson';
      indoorItem.children.push(valueSelector);

      const links = MappingLinksService.extractMappingLinks(zooTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(1);
      expect(links[0].targetNodePath).toContain(catField.id);
      expect(links[0].targetNodePath).toContain(indoorField.id);
      expect(links[0].targetNodePath).not.toContain(abstractAnimalField.id);
    });

    it('should skip maxOccurs>1 unselected abstract wrapper segments from target paths', () => {
      const {
        document: zooTargetDoc,
        zooField,
        abstractAnimalField,
        catField,
        indoorField,
      } = createZooDoc(DocumentType.TARGET_BODY);
      abstractAnimalField.selectedMemberQName = undefined;

      const zooTree = new MappingTree(
        zooTargetDoc.documentType,
        zooTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      zooTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const rootItem = new FieldItem(zooTree, zooField);
      zooTree.children.push(rootItem);
      const catItem = new FieldItem(rootItem, catField);
      rootItem.children.push(catItem);
      const indoorItem = new FieldItem(catItem, indoorField);
      catItem.children.push(indoorItem);
      const valueSelector = new ValueOfSelector(indoorItem);
      valueSelector.expression = '/ns0:ShipOrder/ns0:OrderPerson';
      indoorItem.children.push(valueSelector);

      const links = MappingLinksService.extractMappingLinks(zooTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(1);
      expect(links[0].targetNodePath).not.toContain(abstractAnimalField.id);
      expect(links[0].targetNodePath).toContain(catField.id);
    });
  });

  describe('when XPath validation fails', () => {
    it('should return empty links for invalid XPath expressions', () => {
      const mockValidationResult = new ValidatedXPathParseResult();
      // No parserResult → getExprNode() returns undefined (treated as invalid)
      const validateSpy = vi.spyOn(XPathService, 'validate').mockReturnValue(mockValidationResult);

      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(0);

      validateSpy.mockRestore();
    });
  });

  describe('lineStyle classification', () => {
    let sourceRoot: IField;
    let targetRoot: IField;

    beforeEach(() => {
      sourceRoot = sourceDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(sourceRoot);
      targetRoot = targetDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(targetRoot);
    });

    const createItemWithGuardedNote = (directMappings: [string, string][]) => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetItem = targetRoot.fields.find((f: IField) => f.name === 'Item')!;
      const mapChild = (parent: FieldItem | IfItem, targetName: string, sourceName: string) => {
        const childItem = new FieldItem(parent, targetItem.fields.find((f: IField) => f.name === targetName)!);
        parent.children.push(childItem);
        const vs = new ValueOfSelector(childItem);
        vs.expression = `/ns0:ShipOrder/Item/${sourceName}`;
        childItem.children.push(vs);
      };

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const itemItem = new FieldItem(rootItem, targetItem);
      rootItem.children.push(itemItem);
      const guard = new IfItem(itemItem);
      guard.expression = '/ns0:ShipOrder/Item/Note';
      itemItem.children.push(guard);
      mapChild(guard, 'Note', 'Note');
      for (const [targetName, sourceName] of directMappings) {
        mapChild(itemItem, targetName, sourceName);
      }
      return { manualTree, guard };
    };

    it('should classify copy-of mapping as COPY_OF', () => {
      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const shipToLink = links.find((l) => l.sourceNodePath.includes('ShipTo'));
      expect(shipToLink).toBeDefined();
      expect(shipToLink!.lineStyle).toBe(MappingLineStyle.COPY_OF);
    });

    it('should classify links inside InstructionItem as REGULAR', () => {
      const links = MappingLinksService.extractMappingLinks(tree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const itemChildLinks = links.filter((l) => /for-each-.*fx-(Title|Quantity|Price)/.exec(l.targetNodePath));
      expect(itemChildLinks).toHaveLength(3);
      itemChildLinks.forEach((link) => {
        expect(link.lineStyle).toBe(MappingLineStyle.REGULAR);
      });
    });

    it('should classify container with all children mapped as COMPLETE', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(targetShipTo);

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      for (const childField of targetShipTo.fields) {
        const childItem = new FieldItem(shipToItem, childField);
        shipToItem.children.push(childItem);
        const vs = new ValueOfSelector(childItem);
        vs.expression = `/ns0:ShipOrder/ShipTo/${childField.name}`;
        childItem.children.push(vs);
      }

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(4);
      links.forEach((link) => {
        expect(link.lineStyle).toBe(MappingLineStyle.COMPLETE);
      });
    });

    it('should classify shuffled field mappings as COMPLETE when all children are mapped', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(targetShipTo);

      const sourceShipTo = sourceRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(sourceShipTo);

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      const sourceNames = sourceShipTo.fields.map((f: IField) => f.name);
      const shuffledSourceNames = [...sourceNames].reverse();
      targetShipTo.fields.forEach((targetChild: IField, i: number) => {
        const childItem = new FieldItem(shipToItem, targetChild);
        shipToItem.children.push(childItem);
        const vs = new ValueOfSelector(childItem);
        vs.expression = `/ns0:ShipOrder/ShipTo/${shuffledSourceNames[i]}`;
        childItem.children.push(vs);
      });

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(4);
      links.forEach((link) => {
        expect(link.lineStyle).toBe(MappingLineStyle.COMPLETE);
      });
    });

    it('should classify container with some children unmapped as PARTIAL', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(targetShipTo);

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      const mappedFields = targetShipTo.fields.slice(0, 3);
      for (const childField of mappedFields) {
        const childItem = new FieldItem(shipToItem, childField);
        shipToItem.children.push(childItem);
        const vs = new ValueOfSelector(childItem);
        vs.expression = `/ns0:ShipOrder/ShipTo/${childField.name}`;
        childItem.children.push(vs);
      }

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(3);
      links.forEach((link) => {
        expect(link.lineStyle).toBe(MappingLineStyle.PARTIAL);
      });
    });

    it('should downgrade COMPLETE to PARTIAL when source has extra children', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(targetShipTo);

      const sourceShipTo = sourceRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(sourceShipTo);
      const extraField = new BaseField(sourceShipTo, sourceDoc, 'PostalCode');
      sourceShipTo.fields.push(extraField);

      try {
        const rootItem = new FieldItem(manualTree, targetRoot);
        manualTree.children.push(rootItem);
        const shipToItem = new FieldItem(rootItem, targetShipTo);
        rootItem.children.push(shipToItem);

        for (const childField of targetShipTo.fields) {
          const childItem = new FieldItem(shipToItem, childField);
          shipToItem.children.push(childItem);
          const vs = new ValueOfSelector(childItem);
          vs.expression = `/ns0:ShipOrder/ShipTo/${childField.name}`;
          childItem.children.push(vs);
        }

        const links = MappingLinksService.extractMappingLinks(
          manualTree,
          paramsMap,
          sourceDoc,
          TargetRenderIndex.EMPTY,
        );
        expect(links).toHaveLength(4);
        links.forEach((link) => {
          expect(link.lineStyle).toBe(MappingLineStyle.PARTIAL);
        });
      } finally {
        sourceShipTo.fields.pop();
      }
    });

    it('should downgrade COMPLETE to PARTIAL when duplicate source mappings hide unmapped siblings', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(targetShipTo);

      const sourceShipTo = sourceRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(sourceShipTo);
      const extraField = new BaseField(sourceShipTo, sourceDoc, 'PostalCode');
      sourceShipTo.fields.push(extraField);

      try {
        const rootItem = new FieldItem(manualTree, targetRoot);
        manualTree.children.push(rootItem);
        const shipToItem = new FieldItem(rootItem, targetShipTo);
        rootItem.children.push(shipToItem);

        const targetChildren = targetShipTo.fields;
        targetChildren.forEach((childField: IField, i: number) => {
          const childItem = new FieldItem(shipToItem, childField);
          shipToItem.children.push(childItem);
          const vs = new ValueOfSelector(childItem);
          // Map first two target children to the same source child (Name),
          // so mappedSourceCount would be 4 but unique mapped sources is only 3
          const sourceName = i < 2 ? 'Name' : targetChildren[i].name;
          vs.expression = `/ns0:ShipOrder/ShipTo/${sourceName}`;
          childItem.children.push(vs);
        });

        const links = MappingLinksService.extractMappingLinks(
          manualTree,
          paramsMap,
          sourceDoc,
          TargetRenderIndex.EMPTY,
        );
        expect(links).toHaveLength(4);
        links.forEach((link) => {
          expect(link.lineStyle).toBe(MappingLineStyle.PARTIAL);
        });
      } finally {
        sourceShipTo.fields.pop();
      }
    });

    it('should classify container with a child mapped through a see-through guard as COMPLETE', () => {
      const { manualTree, guard } = createItemWithGuardedNote([
        ['Title', 'Title'],
        ['Quantity', 'Quantity'],
        ['Price', 'Price'],
      ]);
      const singleItemSourceDoc = TestUtil.createSingleItemSourceOrderDoc();
      const renderIndex = buildRenderIndex(manualTree, singleItemSourceDoc);
      expect(renderIndex.isAbsorbed(guard)).toBe(true);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, singleItemSourceDoc, renderIndex);
      expect(links).toHaveLength(4);
      for (const link of links) {
        expect(link.lineStyle).toBe(MappingLineStyle.COMPLETE);
      }
    });

    it('should classify container with an unmapped child as PARTIAL despite a see-through guard', () => {
      const { manualTree, guard } = createItemWithGuardedNote([
        ['Title', 'Title'],
        ['Quantity', 'Quantity'],
      ]);
      const singleItemSourceDoc = TestUtil.createSingleItemSourceOrderDoc();
      const renderIndex = buildRenderIndex(manualTree, singleItemSourceDoc);
      expect(renderIndex.isAbsorbed(guard)).toBe(true);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, singleItemSourceDoc, renderIndex);
      expect(links).toHaveLength(3);
      for (const link of links) {
        expect(link.lineStyle).toBe(MappingLineStyle.PARTIAL);
      }
    });

    it('should downgrade COMPLETE to PARTIAL when a source child is unmapped despite a see-through guard', () => {
      const { manualTree, guard } = createItemWithGuardedNote([
        ['Title', 'Title'],
        ['Quantity', 'Price'],
        ['Price', 'Price'],
      ]);
      const singleItemSourceDoc = TestUtil.createSingleItemSourceOrderDoc();
      const renderIndex = buildRenderIndex(manualTree, singleItemSourceDoc);
      expect(renderIndex.isAbsorbed(guard)).toBe(true);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, singleItemSourceDoc, renderIndex);
      expect(links).toHaveLength(4);
      for (const link of links) {
        expect(link.lineStyle).toBe(MappingLineStyle.PARTIAL);
      }
    });

    it('should classify a standalone copy-of as COPY_OF', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);
      const vs = new CopyOfSelector(shipToItem);
      vs.expression = '/ns0:ShipOrder/ShipTo';
      shipToItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links).toHaveLength(1);
      expect(links[0].lineStyle).toBe(MappingLineStyle.COPY_OF);
      expect(links[0].targetNodePath).toContain(vs.id);
    });

    it('should point a root-level copy-of to its own node, not the document root', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const valueOf = new ValueOfSelector(manualTree);
      valueOf.expression = '/ns0:ShipOrder/OrderId';
      manualTree.children.push(valueOf);
      const copyOf = new CopyOfSelector(manualTree);
      copyOf.expression = '/ns0:ShipOrder/ShipTo';
      manualTree.children.push(copyOf);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const valueOfLink = links.find((link) => link.sourceNodePath.includes('OrderId'))!;
      const copyOfLink = links.find((link) => link.sourceNodePath.includes('ShipTo'))!;

      expect(valueOfLink.targetNodePath).toBe(manualTree.nodePath.toString());
      expect(copyOfLink.targetNodePath).toBe(copyOf.nodePath.toString());
      expect(copyOfLink.targetNodePath).not.toBe(valueOfLink.targetNodePath);
    });

    it('should connect a copy-of to its field row and a value-of next to it to its parent row', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);

      const copyOf = new CopyOfSelector(rootItem);
      copyOf.expression = '/ns0:ShipOrder/ShipTo';
      rootItem.children.push(copyOf);
      const valueOf = new ValueOfSelector(rootItem);
      valueOf.expression = '/ns0:ShipOrder/ns0:OrderPerson';
      rootItem.children.push(valueOf);
      expect(CopyOfPlacementService.getInlineField(copyOf)).toBe(targetShipTo);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const copyOfLink = links.find((link) => link.sourceNodePath.includes('ShipTo'))!;
      const valueOfLink = links.find((link) => link.sourceNodePath.includes('OrderPerson'))!;

      expect(copyOfLink.targetNodePath).toBe(copyOf.nodePath.toString());
      expect(copyOfLink.lineStyle).toBe(MappingLineStyle.COPY_OF);
      expect(valueOfLink.targetNodePath).toBe(rootItem.nodePath.toString());
      expect(valueOfLink.lineStyle).toBe(MappingLineStyle.REGULAR);
    });
  });

  describe('variable reference links', () => {
    it('should draw a $_foo line from variable _foo only, not from foo', () => {
      const rootField = targetDoc.fields[0];
      const targetField = rootField.fields[0];
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const foo = new VariableItem(manualTree, 'foo');
      const underscoreFoo = new VariableItem(manualTree, '_foo');
      manualTree.children.push(foo, underscoreFoo);
      const rootItem = new FieldItem(manualTree, rootField);
      manualTree.children.push(rootItem);
      const fieldItem = new FieldItem(rootItem, targetField);
      rootItem.children.push(fieldItem);
      const vs = new ValueOfSelector(fieldItem);
      vs.expression = '$_foo';
      fieldItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const varLinks = links.filter((l) => l.sourceDocumentNodeId === VARIABLES_DOCUMENT_ID);
      expect(varLinks.map((l) => l.sourceNodePath)).toEqual([`Var:${VARIABLES_DOCUMENT_ID}://${underscoreFoo.id}`]);
    });

    it('should generate Var:// link for $varName expression', () => {
      const rootField = targetDoc.fields[0];
      const targetField = rootField.fields[0];
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const variable = new VariableItem(manualTree, 'myVar');
      manualTree.children.push(variable);
      const rootItem = new FieldItem(manualTree, rootField);
      manualTree.children.push(rootItem);
      const fieldItem = new FieldItem(rootItem, targetField);
      rootItem.children.push(fieldItem);
      const vs = new ValueOfSelector(fieldItem);
      vs.expression = '$myVar';
      fieldItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const varLinks = links.filter((l) => l.sourceDocumentNodeId === VARIABLES_DOCUMENT_ID);
      expect(varLinks).toHaveLength(1);
      expect(varLinks[0].sourceNodePath).toBe(`Var:${VARIABLES_DOCUMENT_ID}://${variable.id}`);
    });

    it('should not generate Var:// link for parameter references', () => {
      const rootField = targetDoc.fields[0];
      const targetField = rootField.fields[0];
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const rootItem = new FieldItem(manualTree, rootField);
      manualTree.children.push(rootItem);
      const fieldItem = new FieldItem(rootItem, targetField);
      rootItem.children.push(fieldItem);
      const paramName = Array.from(paramsMap.values())[0].getReferenceId(manualTree.namespaceMap);
      const vs = new ValueOfSelector(fieldItem);
      vs.expression = `$${paramName}`;
      fieldItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const varLinks = links.filter((l) => l.sourceDocumentNodeId === VARIABLES_DOCUMENT_ID);
      expect(varLinks).toHaveLength(0);
    });

    it('should generate only Var:// link when variable shadows a parameter with the same name', () => {
      const rootField = targetDoc.fields[0];
      const targetField = rootField.fields[0];
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const paramName = Array.from(paramsMap.values())[0].getReferenceId(manualTree.namespaceMap);
      const variable = new VariableItem(manualTree, paramName);
      manualTree.children.push(variable);
      const rootItem = new FieldItem(manualTree, rootField);
      manualTree.children.push(rootItem);
      const fieldItem = new FieldItem(rootItem, targetField);
      rootItem.children.push(fieldItem);
      const vs = new ValueOfSelector(fieldItem);
      vs.expression = `$${paramName}`;
      fieldItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const varLinks = links.filter((l) => l.sourceDocumentNodeId === VARIABLES_DOCUMENT_ID);
      const fieldLinks = links.filter((l) => l.sourceDocumentNodeId !== VARIABLES_DOCUMENT_ID);
      expect(varLinks).toHaveLength(1);
      expect(varLinks[0].sourceNodePath).toBe(variableNodePath(variable.id));
      expect(fieldLinks).toHaveLength(0);
    });

    it('should generate multiple Var:// links for compound expression', () => {
      const rootField = targetDoc.fields[0];
      const targetField = rootField.fields[0];
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const variable1 = new VariableItem(manualTree, 'a');
      const variable2 = new VariableItem(manualTree, 'b');
      manualTree.children.push(variable1, variable2);
      const rootItem = new FieldItem(manualTree, rootField);
      manualTree.children.push(rootItem);
      const fieldItem = new FieldItem(rootItem, targetField);
      rootItem.children.push(fieldItem);
      const vs = new ValueOfSelector(fieldItem);
      vs.expression = 'concat($a, $b)';
      fieldItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const varLinks = links.filter((l) => l.sourceDocumentNodeId === VARIABLES_DOCUMENT_ID);
      expect(varLinks).toHaveLength(2);
      expect(varLinks.map((l) => l.sourceNodePath).sort()).toEqual(
        [variableNodePath(variable1.id), variableNodePath(variable2.id)].sort(),
      );
    });

    describe('read from the syntax tree', () => {
      const buildTree = (variableNames: string[]) => {
        const manualTree = new MappingTree(
          targetDoc.documentType,
          targetDoc.documentId,
          DocumentDefinitionType.XML_SCHEMA,
        );
        manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
        const variables: Record<string, VariableItem> = {};
        for (const name of variableNames) {
          const variable = new VariableItem(manualTree, name);
          manualTree.children.push(variable);
          variables[name] = variable;
        }
        const rootItem = new FieldItem(manualTree, targetDoc.fields[0]);
        manualTree.children.push(rootItem);
        return { manualTree, rootItem, variables };
      };

      const variableLinkSources = (manualTree: MappingTree, targetPath?: string) =>
        MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY)
          .filter((l) => l.sourceDocumentNodeId === VARIABLES_DOCUMENT_ID)
          .filter((l) => targetPath === undefined || l.targetNodePath.startsWith(targetPath))
          .map((l) => l.sourceNodePath);

      it.each([
        ["concat('$x', $y)", ['y']],
        ['$my-var', ['my-var']],
        ['/a[$my-var = 1]', ['my-var']],
        ['$ns:v', []],
      ])('should draw variable lines for %s from %j only', (expression, expected) => {
        const { manualTree, rootItem, variables } = buildTree(['x', 'y', 'my', 'my-var', 'v', 'ns']);
        const fieldItem = new FieldItem(rootItem, targetDoc.fields[0].fields[0]);
        rootItem.children.push(fieldItem);
        const vs = new ValueOfSelector(fieldItem);
        vs.expression = expression;
        fieldItem.children.push(vs);

        expect(variableLinkSources(manualTree)).toEqual(expected.map((name) => variableNodePath(variables[name].id)));
      });

      it.each([
        ['.', ['v']],
        ['Name ! upper-case(.)', ['v']],
        ['$a ! $b', ['a', 'b']],
        ['/ShipOrder/OrderId', []],
      ])('should draw variable lines for a %s body under a $v/Item loop from %j only', (expression, expected) => {
        const { manualTree, rootItem, variables } = buildTree(['v', 'a', 'b']);
        const targetItem = targetDoc.fields[0].fields.find((f: IField) => f.name === 'Item')!;
        const targetTitle = targetItem.fields.find((f: IField) => f.name === 'Title')!;
        const forEach = new ForEachItem(rootItem);
        forEach.expression = '$v/Item';
        rootItem.children.push(forEach);
        const itemItem = new FieldItem(forEach, targetItem);
        forEach.children.push(itemItem);
        const bodyField = new FieldItem(itemItem, targetTitle);
        itemItem.children.push(bodyField);
        const vs = new ValueOfSelector(bodyField);
        vs.expression = expression;
        bodyField.children.push(vs);

        const bodyPath = TargetRenderService.getTargetPath(bodyField, TargetRenderIndex.EMPTY);
        expect(variableLinkSources(manualTree, bodyPath).sort()).toEqual(
          expected.map((name) => variableNodePath(variables[name].id)).sort(),
        );
      });
    });
  });

  describe('source section anchors', () => {
    const buildTreeWithExpression = (expression: string) => {
      const rootField = targetDoc.fields[0];
      const targetField = rootField.fields[0];
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const rootItem = new FieldItem(manualTree, rootField);
      manualTree.children.push(rootItem);
      const fieldItem = new FieldItem(rootItem, targetField);
      rootItem.children.push(fieldItem);
      const vs = new ValueOfSelector(fieldItem);
      vs.expression = expression;
      fieldItem.children.push(vs);
      return manualTree;
    };

    it('should anchor variable links to the variables section', () => {
      const manualTree = buildTreeWithExpression('$myVar');
      manualTree.children.unshift(new VariableItem(manualTree, 'myVar'));

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const varLinks = links.filter((l) => l.sourceDocumentNodeId === VARIABLES_DOCUMENT_ID);

      expect(varLinks).toHaveLength(1);
      expect(varLinks[0].sourceSectionAnchor).toBe(VARIABLES_SECTION_ANCHOR);
    });

    it('should anchor parameter links to the parameters section', () => {
      const manualTree = buildTreeWithExpression('$sourceParam1/ns0:ShipOrder/ns0:OrderPerson');

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);

      expect(links).toHaveLength(1);
      expect(links[0].sourceSectionAnchor).toBe(PARAMETERS_SECTION_ANCHOR);
    });

    it('should leave source body links unanchored', () => {
      const manualTree = buildTreeWithExpression('/ns0:ShipOrder/ns0:OrderPerson');

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);

      expect(links).toHaveLength(1);
      expect(links[0].sourceSectionAnchor).toBeUndefined();
    });
  });

  describe('hasCopyOfDescendant — lineStyle classification via InstructionItem', () => {
    let sourceRoot: IField;
    let targetRoot: IField;

    beforeEach(() => {
      sourceRoot = sourceDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(sourceRoot);
      targetRoot = targetDoc.fields[0];
      DocumentUtilService.resolveTypeFragment(targetRoot);
    });

    const createGuardedCsvRecordTree = () => {
      const csvTargetDoc = createElementRefCsvDocument(DocumentType.TARGET_BODY);
      const csvTree = new MappingTree(
        csvTargetDoc.documentType,
        csvTargetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const csvField = csvTargetDoc.fields[0];
      const recordField = csvField.fields.find((f: IField) => f.name === 'CSV_r')!;
      DocumentUtilService.resolveTypeFragment(recordField);

      const rootItem = new FieldItem(csvTree, csvField);
      csvTree.children.push(rootItem);
      const guard = new IfItem(rootItem);
      guard.expression = '/CSV/CSV_r';
      rootItem.children.push(guard);
      const recordItem = new FieldItem(guard, recordField);
      guard.children.push(recordItem);
      return { csvTree, guard, recordItem };
    };

    // N1 — bug #1: FieldItem → WhenItem → CopyOfSelector  →  COPY_OF
    it('should classify copy-of under WhenItem as COPY_OF', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      const whenItem = new WhenItem(shipToItem);
      whenItem.expression = 'true()';
      shipToItem.children.push(whenItem);
      const vs = new CopyOfSelector(whenItem);
      vs.expression = '/ns0:ShipOrder/ShipTo';
      whenItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links[0].lineStyle).toBe(MappingLineStyle.COPY_OF);
    });

    // N2 — bug #1: FieldItem → OtherwiseItem → CopyOfSelector  →  COPY_OF
    it('should classify copy-of under OtherwiseItem as COPY_OF', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      const otherwiseItem = new OtherwiseItem(shipToItem);
      shipToItem.children.push(otherwiseItem);
      const vs = new CopyOfSelector(otherwiseItem);
      vs.expression = '/ns0:ShipOrder/ShipTo';
      otherwiseItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links[0].lineStyle).toBe(MappingLineStyle.COPY_OF);
    });

    // N3 — bug #1: FieldItem → IfItem → CopyOfSelector  →  COPY_OF
    it('should classify copy-of under IfItem as COPY_OF', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      const ifItem = new IfItem(shipToItem);
      ifItem.expression = 'true()';
      shipToItem.children.push(ifItem);
      const vs = new CopyOfSelector(ifItem);
      vs.expression = '/ns0:ShipOrder/ShipTo';
      ifItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links[0].lineStyle).toBe(MappingLineStyle.COPY_OF);
    });

    // See-through guard: a container FieldItem with a sole CopyOfSelector (not recursive
    // children) wrapped by a see-through guard must classify exactly as if it weren't wrapped
    // at all (COPY_OF here, not forced REGULAR), since the user never sees the wrapping IfItem.
    it('should classify a sole-copy-of container directly inside a see-through IfItem by its own shape, not REGULAR', () => {
      const csvSourceDoc = createElementRefSingleRowCsvDocument(DocumentType.SOURCE_BODY);
      const { csvTree, guard, recordItem } = createGuardedCsvRecordTree();
      // The copy-of stands for the record element itself, so it sits in the guard without a field item.
      const vs = new CopyOfSelector(guard);
      vs.expression = '/CSV/CSV_r';
      guard.children = [vs];
      expect(recordItem.parent).toBe(guard);
      const renderIndex = buildRenderIndex(csvTree, csvSourceDoc);
      expect(renderIndex.isAbsorbed(guard)).toBe(true);

      const links = MappingLinksService.extractMappingLinks(csvTree, paramsMap, csvSourceDoc, renderIndex);
      const recordLink = links.find((l) => l.targetNodePath.endsWith(vs.id));
      expect(recordLink).toBeDefined();
      expect(recordLink!.targetNodePath).not.toMatch('/if-');
      expect(recordLink!.lineStyle).toBe(MappingLineStyle.COPY_OF);
    });

    // A container with RECURSIVE FieldItem children never matches the see-through shape (only a
    // sole selector does), even when its target and source are both optional. Its guard stays a
    // visible if, so classification falls back to REGULAR exactly like the visible IfItem case
    // below, instead of the COMPLETE a see-through guard would give.
    it('should keep the guard of a recursive-children container visible, so it classifies as REGULAR, not COMPLETE', () => {
      const csvSourceDoc = createElementRefSingleRowCsvDocument(DocumentType.SOURCE_BODY);
      const { csvTree, guard, recordItem } = createGuardedCsvRecordTree();
      for (const childField of recordItem.field.fields) {
        const childItem = new FieldItem(recordItem, childField);
        recordItem.children.push(childItem);
        const vs = new ValueOfSelector(childItem);
        vs.expression = `/CSV/CSV_r/${childField.name}`;
        childItem.children.push(vs);
      }
      const renderIndex = buildRenderIndex(csvTree, csvSourceDoc);
      expect(renderIndex.isAbsorbed(guard)).toBe(false);

      const links = MappingLinksService.extractMappingLinks(csvTree, paramsMap, csvSourceDoc, renderIndex);
      const idLink = links.find((l) => l.targetNodePath.includes('fx-ID'));
      expect(idLink).toBeDefined();
      expect(idLink!.targetNodePath).toMatch('/if-');
      expect(idLink!.lineStyle).toBe(MappingLineStyle.REGULAR);
    });

    it('should still force REGULAR for a container inside a visible IfItem', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(targetShipTo);
      const sourceShipTo = sourceRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(sourceShipTo);

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const ifItem = new IfItem(rootItem);
      ifItem.expression = '/ns0:ShipOrder/ShipTo';
      rootItem.children.push(ifItem);
      const shipToItem = new FieldItem(ifItem, targetShipTo);
      ifItem.children.push(shipToItem);
      for (const childField of targetShipTo.fields) {
        const childItem = new FieldItem(shipToItem, childField);
        shipToItem.children.push(childItem);
        const vs = new ValueOfSelector(childItem);
        vs.expression = `/ns0:ShipOrder/ShipTo/${childField.name}`;
        childItem.children.push(vs);
      }
      const renderIndex = buildRenderIndex(manualTree, sourceDoc);
      expect(renderIndex.isAbsorbed(ifItem)).toBe(false);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, renderIndex);
      const nameLink = links.find((l) => l.targetNodePath.includes('fx-Name'));
      expect(nameLink).toBeDefined();
      expect(nameLink!.lineStyle).toBe(MappingLineStyle.REGULAR);
    });

    // N4 — bug #1: FieldItem → ChooseItem → WhenItem → CopyOfSelector  →  COPY_OF
    it('should classify copy-of under ChooseItem → WhenItem as COPY_OF', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      const chooseItem = new ChooseItem(shipToItem);
      shipToItem.children.push(chooseItem);
      const whenItem = new WhenItem(chooseItem);
      whenItem.expression = 'true()';
      chooseItem.children.push(whenItem);
      const vs = new CopyOfSelector(whenItem);
      vs.expression = '/ns0:ShipOrder/ShipTo';
      whenItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      expect(links[0].lineStyle).toBe(MappingLineStyle.COPY_OF);
    });

    // N5 — bug #1: FieldItem → ChooseItem → {WhenItem, OtherwiseItem} → CopyOfSelector  →  COPY_OF
    it('should classify copy-of under ChooseItem with WhenItem and OtherwiseItem as COPY_OF', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      const chooseItem = new ChooseItem(shipToItem);
      shipToItem.children.push(chooseItem);

      const whenItem = new WhenItem(chooseItem);
      whenItem.expression = 'true()';
      chooseItem.children.push(whenItem);
      const vs1 = new CopyOfSelector(whenItem);
      vs1.expression = '/ns0:ShipOrder/ShipTo';
      whenItem.children.push(vs1);

      const otherwiseItem = new OtherwiseItem(chooseItem);
      chooseItem.children.push(otherwiseItem);
      const vs2 = new CopyOfSelector(otherwiseItem);
      vs2.expression = '/ns0:ShipOrder/ShipTo';
      otherwiseItem.children.push(vs2);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const shipToLinks = links.filter((l) => l.targetNodePath.includes(shipToItem.id));
      expect(shipToLinks.length).toBeGreaterThan(0);
      shipToLinks.forEach((link) => {
        expect(link.lineStyle).toBe(MappingLineStyle.COPY_OF);
      });
    });

    // N6 — recursion boundary: CopyOf under FieldItem(child) must NOT propagate upward
    it('should NOT classify as COPY_OF when CopyOfSelector is nested under a child FieldItem', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(targetShipTo);
      const nameField = targetShipTo.fields.find((f: IField) => f.name === 'Name')!;

      // shipToItem directly under the tree root — no outer parentLineStyle
      const shipToItem = new FieldItem(manualTree, targetShipTo);
      manualTree.children.push(shipToItem);

      // A direct ValueOfSelector so extractMappingLinks actually produces a link for shipToItem
      const directVs = new ValueOfSelector(shipToItem);
      directVs.expression = '/ns0:ShipOrder/ShipTo/Name';
      shipToItem.children.push(directVs);

      // IfItem under shipToItem (no direct FieldItem children → childFieldItems=[])
      const ifItem = new IfItem(shipToItem);
      ifItem.expression = 'true()';
      shipToItem.children.push(ifItem);

      // FieldItem(Name) under IfItem — recursion must stop here
      const nameItem = new FieldItem(ifItem, nameField);
      ifItem.children.push(nameItem);
      const copyOf = new CopyOfSelector(nameItem);
      copyOf.expression = '/ns0:ShipOrder/ShipTo/Name';
      nameItem.children.push(copyOf);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const shipToLink = links.find(
        (l) => l.targetNodePath.includes(shipToItem.id) && !l.targetNodePath.includes(nameItem.id),
      );
      expect(shipToLink).toBeDefined();
      expect(shipToLink!.lineStyle).not.toBe(MappingLineStyle.COPY_OF);
    });

    // N7 — bug #2: all container children have CopyOf under WhenItem  →  COMPLETE
    it('should classify COMPLETE when all container children have copy-of under WhenItem', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const sourceShipTo = sourceRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(sourceShipTo);

      const parentField = new BaseField(targetRoot, targetDoc, 'ParentContainer');

      // containerA — hasChildren = true (has a sub-field)
      const containerA = new BaseField(parentField, targetDoc, 'ContainerA');
      containerA.fields.push(new BaseField(containerA, targetDoc, 'SubA'));
      parentField.fields.push(containerA);

      // leaf fields for ALL source ShipTo children — avoids hasExtraSourceChildren downgrade
      const sourceChildNames = sourceShipTo.fields.filter((f: IField) => !f.isAttribute).map((f: IField) => f.name);
      const leafFields = sourceChildNames.map((name: string) => new BaseField(parentField, targetDoc, name));
      leafFields.forEach((f: BaseField) => parentField.fields.push(f));

      targetRoot.fields.push(parentField);

      try {
        const rootItem = new FieldItem(manualTree, targetRoot);
        manualTree.children.push(rootItem);
        const parentItem = new FieldItem(rootItem, parentField);
        rootItem.children.push(parentItem);

        // containerItem: WhenItem → CopyOfSelector
        const containerItem = new FieldItem(parentItem, containerA);
        parentItem.children.push(containerItem);
        const whenItem = new WhenItem(containerItem);
        whenItem.expression = 'true()';
        containerItem.children.push(whenItem);
        const copyOf = new CopyOfSelector(whenItem);
        copyOf.expression = '/ns0:ShipOrder/ShipTo';
        whenItem.children.push(copyOf);

        // leafItems: each maps to one source ShipTo child → all source children covered
        let firstLeafItem: FieldItem | undefined;
        for (let i = 0; i < leafFields.length; i++) {
          const leafItem = new FieldItem(parentItem, leafFields[i]);
          parentItem.children.push(leafItem);
          const vs = new ValueOfSelector(leafItem);
          vs.expression = `/ns0:ShipOrder/ShipTo/${sourceChildNames[i]}`;
          leafItem.children.push(vs);
          if (!firstLeafItem) firstLeafItem = leafItem;
        }

        const links = MappingLinksService.extractMappingLinks(
          manualTree,
          paramsMap,
          sourceDoc,
          TargetRenderIndex.EMPTY,
        );
        const leafLink = links.find((l) => l.targetNodePath.includes(firstLeafItem!.id));
        expect(leafLink).toBeDefined();
        expect(leafLink!.lineStyle).toBe(MappingLineStyle.COMPLETE);
      } finally {
        targetRoot.fields.pop();
      }
    });

    // N8 — bug #2: only some container children have CopyOf under WhenItem  →  PARTIAL
    it('should classify PARTIAL when only some container children have copy-of under WhenItem', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

      const sourceShipTo = sourceRoot.fields.find((f: IField) => f.name === 'ShipTo')!;
      DocumentUtilService.resolveTypeFragment(sourceShipTo);
      const sourceName = sourceShipTo.fields.find((f: IField) => f.name === 'Name')!;

      const parentField = new BaseField(targetRoot, targetDoc, 'ParentContainer2');

      const containerA = new BaseField(parentField, targetDoc, 'ContainerA2');
      containerA.fields.push(new BaseField(containerA, targetDoc, 'SubA2'));

      const containerB = new BaseField(parentField, targetDoc, 'ContainerB2');
      containerB.fields.push(new BaseField(containerB, targetDoc, 'SubB2'));

      const leafField = new BaseField(parentField, targetDoc, 'LeafField2');

      parentField.fields.push(containerA, containerB, leafField);
      targetRoot.fields.push(parentField);

      try {
        const rootItem = new FieldItem(manualTree, targetRoot);
        manualTree.children.push(rootItem);
        const parentItem = new FieldItem(rootItem, parentField);
        rootItem.children.push(parentItem);

        // containerItemA: WhenItem → CopyOfSelector  ✓
        const containerItemA = new FieldItem(parentItem, containerA);
        parentItem.children.push(containerItemA);
        const whenItem = new WhenItem(containerItemA);
        whenItem.expression = 'true()';
        containerItemA.children.push(whenItem);
        const copyOf = new CopyOfSelector(whenItem);
        copyOf.expression = '/ns0:ShipOrder/ShipTo/Name';
        whenItem.children.push(copyOf);

        // containerItemB: direct ValueOfSelector (NOT CopyOf)  ✗
        const containerItemB = new FieldItem(parentItem, containerB);
        parentItem.children.push(containerItemB);
        const vs2 = new ValueOfSelector(containerItemB);
        vs2.expression = `/ns0:ShipOrder/ShipTo/${sourceName.name}`;
        containerItemB.children.push(vs2);

        // leafItem: ValueOfSelector
        const leafItem = new FieldItem(parentItem, leafField);
        parentItem.children.push(leafItem);
        const vs3 = new ValueOfSelector(leafItem);
        vs3.expression = `/ns0:ShipOrder/ShipTo/${sourceName.name}`;
        leafItem.children.push(vs3);

        const links = MappingLinksService.extractMappingLinks(
          manualTree,
          paramsMap,
          sourceDoc,
          TargetRenderIndex.EMPTY,
        );
        const leafLink = links.find((l) => l.targetNodePath.includes(leafItem.id));
        expect(leafLink).toBeDefined();
        expect(leafLink!.lineStyle).toBe(MappingLineStyle.PARTIAL);
      } finally {
        targetRoot.fields.pop();
      }
    });

    // N9 — regression guard: WhenItem with ValueOfSelector (NOT CopyOf)  →  REGULAR
    it('should classify as REGULAR when InstructionItem contains only ValueOfSelector (no CopyOf)', () => {
      const manualTree = new MappingTree(
        targetDoc.documentType,
        targetDoc.documentId,
        DocumentDefinitionType.XML_SCHEMA,
      );
      manualTree.namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const targetShipTo = targetRoot.fields.find((f: IField) => f.name === 'ShipTo')!;

      const rootItem = new FieldItem(manualTree, targetRoot);
      manualTree.children.push(rootItem);
      const shipToItem = new FieldItem(rootItem, targetShipTo);
      rootItem.children.push(shipToItem);

      const whenItem = new WhenItem(shipToItem);
      whenItem.expression = 'true()';
      shipToItem.children.push(whenItem);
      const vs = new ValueOfSelector(whenItem);
      vs.expression = '/ns0:ShipOrder/ShipTo/Name';
      whenItem.children.push(vs);

      const links = MappingLinksService.extractMappingLinks(manualTree, paramsMap, sourceDoc, TargetRenderIndex.EMPTY);
      const shipToLinks = links.filter((l) => l.targetNodePath.includes(shipToItem.id));
      expect(shipToLinks.length).toBeGreaterThan(0);
      shipToLinks.forEach((link) => {
        expect(link.lineStyle).toBe(MappingLineStyle.REGULAR);
      });
    });
  });
});
