import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
  IField,
  PrimitiveDocument,
} from '../../../models/datamapper/document';
import {
  CopyOfSelector,
  FieldItem,
  IfItem,
  MappingTree,
  UnknownMappingItem,
  ValueOfSelector,
} from '../../../models/datamapper/mapping';
import {
  AbstractFieldNodeData,
  AddMappingNodeData,
  ChoiceFieldNodeData,
  CopyOfFieldNodeData,
  DocumentNodeData,
  FieldItemNodeData,
  FieldNodeData,
  MappingNodeData,
  NodeData,
  SequenceFieldNodeData,
  TargetChoiceFieldNodeData,
  TargetDocumentNodeData,
  UnknownMappingNodeData,
} from '../../../models/datamapper/visualization';
import { JsonSchemaField } from '../../../services/document/json-schema/json-schema-document.model';
import { XmlSchemaDocument } from '../../../services/document/xml-schema/xml-schema-document.model';
import { MappingService } from '../../../services/mapping/mapping.service';
import { AbstractFieldService } from '../../../services/visualization/abstract-field.service';
import { TargetRenderService } from '../../../services/visualization/target-render.service';
import { VisualizationService } from '../../../services/visualization/visualization.service';
import { VisualizationUtilService } from '../../../services/visualization/visualization-util.service';
import {
  createTargetTree,
  descendantRow,
  documentRows,
  findField,
  NS_POC,
  parseXsdDocument,
  rowsOf,
  rowWhere,
  selectChoiceMember,
  selectTargetChoiceMemberItem,
} from '../../../stubs/datamapper/cardinality-test-helpers';
import {
  getChoiceRepeatingAbstractXsd,
  getOptionalWrapperMembersXsd,
  getRestrictionInheritanceXsd,
  getX12850DfdlXsd,
  TestUtil,
} from '../../../stubs/datamapper/data-mapper';
import { createGuardedCsvCopyOfRow, createGuardedCsvRows } from '../../../stubs/datamapper/target-render-test-helpers';
import { addGuard, appendCopyOf, mapField } from '../../../stubs/datamapper/target-row-test-helpers';
import { NodeTitle } from './NodeTitle';

const OPTIONAL_MEMBER_SOURCE = '/ns0:Root/ns0:OptionalChoice/ns0:Required';

const parseMembersDoc = (documentType: DocumentType): XmlSchemaDocument =>
  parseXsdDocument(documentType, 'OptionalWrapperMembers.xsd', getOptionalWrapperMembersXsd(), {
    namespaceUri: NS_POC,
    name: 'Root',
  });

const parseChoiceRepeatingDoc = (documentType: DocumentType): XmlSchemaDocument =>
  parseXsdDocument(documentType, 'ChoiceRepeatingAbstract.xsd', getChoiceRepeatingAbstractXsd(), {
    namespaceUri: NS_POC,
    name: 'Root',
  });

describe('NodeTitle', () => {
  const createMockField = () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    return shipOrderDoc.fields[0];
  };

  it('should render document title with Title component when isDocument is true', () => {
    const primitiveDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
    );
    const documentNodeData = new DocumentNodeData(primitiveDoc);

    render(<NodeTitle nodeData={documentNodeData} isDocument rank={0} />);

    const titleElement = screen.getByRole('heading', { level: 5 });
    expect(titleElement).toBeInTheDocument();
    expect(titleElement).toHaveTextContent('Body');
  });

  it('should render field title with Truncate when isDocument is false', () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    const documentNodeData = new DocumentNodeData(shipOrderDoc);
    const mockField = createMockField();
    const fieldNodeData = new FieldNodeData(documentNodeData, mockField);

    render(<NodeTitle nodeData={fieldNodeData} isDocument={false} rank={0} />);

    expect(screen.getByText(mockField.displayName)).toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('should render with truncate class by default for document node', () => {
    const primitiveDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
    );
    const documentNodeData = new DocumentNodeData(primitiveDoc);

    render(<NodeTitle nodeData={documentNodeData} isDocument={false} rank={0} />);

    const element = screen.getByText('Body');
    expect(element).toHaveClass('node-title__text');
  });

  it('should render content correctly with custom className', () => {
    const primitiveDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
    );
    const documentNodeData = new DocumentNodeData(primitiveDoc);
    const customClass = 'custom-test-class';

    render(<NodeTitle nodeData={documentNodeData} isDocument className={customClass} rank={0} />);

    const titleElement = screen.getByRole('heading', { level: 5 });
    expect(titleElement).toBeInTheDocument();
    expect(titleElement).toHaveTextContent('Body');
  });

  it('should handle PrimitiveDocument node data', () => {
    const primitiveDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, 'primitive-doc'),
    );
    const primitiveNodeData = new DocumentNodeData(primitiveDoc);

    render(<NodeTitle nodeData={primitiveNodeData} isDocument rank={0} />);

    const titleElement = screen.getByRole('heading', { level: 5 });
    expect(titleElement).toBeInTheDocument();
    expect(titleElement).toHaveTextContent('primitive-doc');
  });

  it('should handle long titles with truncation', () => {
    const longTitle = 'This is a very long document title that should be truncated properly when rendered';
    const primitiveDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, longTitle),
    );
    const documentNodeData = new DocumentNodeData(primitiveDoc);

    render(<NodeTitle nodeData={documentNodeData} isDocument rank={0} />);

    const titleElement = screen.getByRole('heading', { level: 5 });
    expect(titleElement).toBeInTheDocument();
    expect(titleElement).toHaveTextContent(longTitle);
  });

  it('should render with truncate class by default', () => {
    const primitiveDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
    );
    const documentNodeData = new DocumentNodeData(primitiveDoc);

    render(<NodeTitle nodeData={documentNodeData} isDocument={false} rank={0} />);

    const element = screen.getByText('Body');
    expect(element).toHaveClass('node-title__text');
  });

  it('should handle undefined className gracefully', () => {
    const primitiveDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
    );
    const documentNodeData = new DocumentNodeData(primitiveDoc);

    render(<NodeTitle nodeData={documentNodeData} isDocument={false} className={undefined} rank={0} />);

    const element = screen.getByText('Body');
    expect(element).toHaveClass('node-title__text');
  });

  it('should display an optional icon when the field information is optional', async () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    const documentNodeData = new DocumentNodeData(shipOrderDoc);
    const mockField = createMockField();
    const fieldNodeData = new FieldNodeData(documentNodeData, mockField);
    fieldNodeData.field.minOccurs = 0;

    render(<NodeTitle nodeData={fieldNodeData} isDocument={false} rank={0} />);

    const element = screen.getByRole('img', { name: 'Optional' });
    expect(element).toBeVisible();
  });

  it('should display an repeat 0+ icon when the field information can be repeated 0+ times', async () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    const documentNodeData = new DocumentNodeData(shipOrderDoc);
    const mockField = createMockField();
    const fieldNodeData = new FieldNodeData(documentNodeData, mockField);
    fieldNodeData.field.minOccurs = 0;
    fieldNodeData.field.maxOccurs = 'unbounded';

    render(<NodeTitle nodeData={fieldNodeData} isDocument={false} rank={0} />);

    const element = screen.getByRole('img', { name: 'Repeating, optional' });
    expect(element).toBeVisible();
  });

  it('should display an repeat 1+ icon when the field information can be repeated 1+ times', async () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    const documentNodeData = new DocumentNodeData(shipOrderDoc);
    const mockField = createMockField();
    const fieldNodeData = new FieldNodeData(documentNodeData, mockField);
    fieldNodeData.field.minOccurs = 1;
    fieldNodeData.field.maxOccurs = 'unbounded';

    render(<NodeTitle nodeData={fieldNodeData} isDocument={false} rank={0} />);

    const element = screen.getByRole('img', { name: 'Repeating, required' });
    expect(element).toBeVisible();
  });

  it('should display a nullable icon when the field can be nilled', () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    const documentNodeData = new DocumentNodeData(shipOrderDoc);
    const mockField = createMockField();
    const fieldNodeData = new FieldNodeData(documentNodeData, mockField);
    fieldNodeData.field.nillable = true;

    render(<NodeTitle nodeData={fieldNodeData} isDocument={false} rank={0} />);

    expect(screen.getByLabelText('Nullable')).toBeVisible();
  });

  describe('UnknownMappingNodeData', () => {
    const createUnknownNodeData = () => {
      const element = document.createElementNS('http://www.w3.org/1999/XSL/Transform', 'apply-templates');
      element.setAttribute('select', '/ns0:ShipOrder/Item');
      const targetDoc = TestUtil.createTargetOrderDoc();
      const tree = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, DocumentDefinitionType.XML_SCHEMA);
      const parentNode = new TargetDocumentNodeData(targetDoc, tree);
      const unknownItem = new UnknownMappingItem(tree, element);
      return new UnknownMappingNodeData(parentNode, unknownItem);
    };

    it('should render a yellow label with "unknown" title', () => {
      render(<NodeTitle nodeData={createUnknownNodeData()} isDocument={false} rank={0} />);
      expect(screen.getByText('unknown')).toBeInTheDocument();
    });

    it('should show XML snippet in popover when label is clicked', async () => {
      const user = userEvent.setup();
      render(<NodeTitle nodeData={createUnknownNodeData()} isDocument={false} rank={0} />);

      await user.click(screen.getByText('unknown'));

      await waitFor(() => {
        expect(screen.getByText(/apply-templates/)).toBeInTheDocument();
      });
    });
  });

  it('should render choice wrapper with Label badge and italic member text', () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    const documentNodeData = new DocumentNodeData(shipOrderDoc);
    const baseField = shipOrderDoc.fields[0];
    const memberFields = [
      { ...baseField, name: 'email', displayName: 'email', fields: [] },
      { ...baseField, name: 'phone', displayName: 'phone', fields: [] },
    ];
    const choiceField = {
      ...baseField,
      name: '__choice__',
      displayName: 'choice',
      wrapperKind: 'choice' as const,
      fields: memberFields,
    } as unknown as typeof baseField;
    const choiceNodeData = new ChoiceFieldNodeData(documentNodeData, choiceField);

    render(<NodeTitle nodeData={choiceNodeData} isDocument={false} rank={0} />);

    expect(screen.getByText('choice')).toBeInTheDocument();
    const memberText = screen.getByText('email | phone');
    expect(memberText).toBeInTheDocument();
    expect(memberText).toHaveClass('node-title__text__choice');
  });

  it('should render abstract wrapper with Label badge and distinct member text', () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    const documentNodeData = new DocumentNodeData(shipOrderDoc);
    const baseField = shipOrderDoc.fields[0];
    const memberFields = [
      { ...baseField, name: 'Cat', displayName: 'Cat', fields: [] },
      { ...baseField, name: 'Dog', displayName: 'Dog', fields: [] },
    ];
    const abstractField = {
      ...baseField,
      name: 'AbstractAnimal',
      displayName: 'abstract',
      wrapperKind: 'abstract' as const,
      fields: memberFields,
    } as unknown as typeof baseField;
    const abstractNodeData = new AbstractFieldNodeData(documentNodeData, abstractField);

    render(<NodeTitle nodeData={abstractNodeData} isDocument={false} rank={0} />);

    expect(screen.getByText('abstract')).toBeInTheDocument();
    const memberText = screen.getByText('Cat | Dog');
    expect(memberText).toBeInTheDocument();
    expect(memberText).toHaveClass('node-title__text__abstract');
  });

  it('should render a selected sequence branch as a bare "sequence" badge without its member label', () => {
    const shipOrderDoc = TestUtil.createSourceOrderDoc();
    const documentNodeData = new DocumentNodeData(shipOrderDoc);
    const baseField = shipOrderDoc.fields[0];
    const sequenceField = {
      ...baseField,
      name: '__sequence__',
      displayName: 'sequence',
      wrapperKind: 'sequence' as const,
      fields: [
        { ...baseField, name: 'key', displayName: 'key', fields: [] },
        { ...baseField, name: 'value', displayName: 'value', fields: [] },
      ],
    } as unknown as typeof baseField;
    const sequenceNodeData = new SequenceFieldNodeData(documentNodeData, sequenceField);

    render(<NodeTitle nodeData={sequenceNodeData} isDocument={false} rank={0} />);

    expect(screen.getByText('sequence')).toBeInTheDocument();
    // The member label must not be rendered as the node title — the children are shown as sub-nodes.
    expect(screen.queryByText('key, value')).not.toBeInTheDocument();
  });

  it('should render a per-instance collection FieldItemNodeData whose field is a sequence as a "sequence" badge', () => {
    // Regression for #3802: a repeating (maxOccurs>1) choice renders its selected sequence branch
    // as a FieldItemNodeData, which must show the same bare "sequence" badge as the maxOccurs=1
    // case — not the raw synthetic literal "sequence" nor the composed "key, value" member label.
    const targetDoc = TestUtil.createTargetOrderDoc();
    const tree = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, DocumentDefinitionType.XML_SCHEMA);
    const targetDocNodeData = new TargetDocumentNodeData(targetDoc, tree);
    const baseField = targetDoc.fields[0];
    const sequenceField = {
      ...baseField,
      name: '__sequence__',
      displayName: 'sequence',
      wrapperKind: 'sequence' as const,
      fields: [
        { ...baseField, name: 'key', displayName: 'key', fields: [] },
        { ...baseField, name: 'value', displayName: 'value', fields: [] },
      ],
    } as unknown as typeof baseField;
    const fieldItem = new FieldItem(tree, sequenceField);
    const fieldItemNodeData = new FieldItemNodeData(targetDocNodeData, fieldItem);

    render(<NodeTitle nodeData={fieldItemNodeData} isDocument={false} rank={0} />);

    expect(screen.getByText('sequence')).toBeInTheDocument();
    expect(screen.queryByText('key, value')).not.toBeInTheDocument();
  });

  it('should not display popover for MappingNodeData', async () => {
    const user = userEvent.setup();
    const targetDoc = TestUtil.createTargetOrderDoc();
    const targetDocNodeData = new TargetDocumentNodeData(
      targetDoc,
      new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, DocumentDefinitionType.XML_SCHEMA),
    );
    const mockMapping = { id: 'test-mapping', name: 'if' };
    const mappingNodeData = new MappingNodeData(targetDocNodeData, mockMapping as IfItem);

    render(<NodeTitle nodeData={mappingNodeData} isDocument={false} rank={0} />);

    const element = screen.getByText('if');
    await user.hover(element);

    await waitFor(
      () => {
        expect(screen.queryByText(/minOccurs/)).not.toBeInTheDocument();
        expect(screen.queryByText(/maxOccurs/)).not.toBeInTheDocument();
      },
      { timeout: 1000 },
    );
  });

  describe('optional guard on the occurrence badges', () => {
    it.each([
      ['Opt', 'guardedOptional', 'Optional, written only when its source exists', '/CSV/STATUS'],
      ['0+', 'guardedRepeating', 'Repeating, optional, written only when its source exists', '/CSV/CSV_r'],
    ] as const)('should mark, name and explain a guarded %s badge', async (_badge, row, name, guardTest) => {
      const user = userEvent.setup();
      render(<NodeTitle nodeData={createGuardedCsvRows()[row]} isDocument={false} rank={0} />);

      const badge = screen.getByRole('img', { name });
      expect(badge).toHaveClass('datamapper-marker-field--active-guard');
      await user.hover(badge);
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        `Optional guard: This field is written only when ${guardTest} exists in the source.`,
      );
    });

    it('should mark and explain the Opt badge of a guarded copy-of row too', async () => {
      const user = userEvent.setup();
      const copyOfRow = createGuardedCsvCopyOfRow();
      expect(copyOfRow.autoOptionalIfItem).toBeDefined();
      render(<NodeTitle nodeData={copyOfRow} isDocument={false} rank={0} />);

      const badge = screen.getByRole('img', { name: /written only when its source exists/ });
      expect(badge).toHaveClass('datamapper-marker-field--active-guard');
      await user.hover(badge);
      expect(await screen.findByRole('tooltip')).toHaveTextContent('Optional guard');
    });

    it('should keep the plain Opt badge, without a tooltip, on an optional field without a guard', async () => {
      const user = userEvent.setup();
      render(<NodeTitle nodeData={createGuardedCsvRows().unguardedOptional} isDocument={false} rank={0} />);

      const badge = screen.getByRole('img', { name: 'Optional' });
      expect(badge).not.toHaveClass('datamapper-marker-field--active-guard');
      await user.hover(badge);
      await expect(screen.findByRole('tooltip', undefined, { timeout: 600 })).rejects.toThrow();
    });

    describe('the guard changes only the tooltip, the class and the aria label, never whether a marker shows', () => {
      const renderTarget = (targetDoc: XmlSchemaDocument, tree: MappingTree) => {
        const renderIndex = TargetRenderService.buildIndex(tree, {
          sourceParameterMap: new Map(),
          sourceBody: parseMembersDoc(DocumentType.SOURCE_BODY),
        });
        const [rootRow] = VisualizationService.generateStructuredDocumentChildren(
          new TargetDocumentNodeData(targetDoc, tree, renderIndex),
        );
        return { rootRow, renderIndex };
      };

      const guardedRowWhere = (
        targetDoc: XmlSchemaDocument,
        tree: MappingTree,
        predicate: (row: NodeData) => boolean,
      ): NodeData => descendantRow(renderTarget(targetDoc, tree).rootRow, predicate, 'for the mapped member');

      const createChoiceRepeatingTarget = (elementName: string) => {
        const targetDoc = parseChoiceRepeatingDoc(DocumentType.TARGET_BODY);
        const tree = createTargetTree(targetDoc, { ns0: NS_POC });
        const rootItem = MappingService.createFieldItem(tree, targetDoc.fields[0]);
        const elementItem = MappingService.createFieldItem(rootItem, findField(targetDoc, elementName));
        return { targetDoc, tree, elementItem, member: findField(elementItem.field, 'Required') };
      };

      it('should show the guarded Opt badge on a member of an optional choice', async () => {
        const user = userEvent.setup();
        const targetDoc = parseMembersDoc(DocumentType.TARGET_BODY);
        const tree = createTargetTree(targetDoc, { ns0: NS_POC });
        const { elementItem: optionalChoiceItem, member } = selectTargetChoiceMemberItem(
          targetDoc,
          tree,
          'OptionalChoice',
          'Required',
        );
        expect(member.minOccurs).toBe(1);
        const { guard } = addGuard(optionalChoiceItem, member, OPTIONAL_MEMBER_SOURCE);

        const row = guardedRowWhere(
          targetDoc,
          tree,
          (node) => node instanceof FieldItemNodeData && node.autoOptionalIfItem === guard,
        );
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        const badge = screen.getByRole('img', { name: 'Optional, written only when its source exists' });
        expect(badge).toHaveClass('datamapper-marker-field--active-guard');
        await user.hover(badge);
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Optional guard');
      });

      it('should show the guarded 0+ badge, not Repeat1, on a member of an optional repeating choice', () => {
        const { targetDoc, tree, elementItem, member } = createChoiceRepeatingTarget('RequiredMemberInOptionalChoice');
        expect(member.minOccurs).toBe(1);
        const { guard } = addGuard(elementItem, member, OPTIONAL_MEMBER_SOURCE);

        const row = guardedRowWhere(
          targetDoc,
          tree,
          (node) => node instanceof FieldItemNodeData && node.autoOptionalIfItem === guard,
        );
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(
          screen.getByRole('img', { name: 'Repeating, optional, written only when its source exists' }),
        ).toHaveClass('datamapper-marker-field--active-guard');
        expect(screen.queryByRole('img', { name: 'Repeating, required' })).not.toBeInTheDocument();
      });

      it('should show the plain 0+ badge on that member without a guard', () => {
        const { targetDoc, tree, elementItem, member } = createChoiceRepeatingTarget('RequiredMemberInOptionalChoice');
        const { fieldItem } = mapField(elementItem, member, OPTIONAL_MEMBER_SOURCE);

        const row = guardedRowWhere(
          targetDoc,
          tree,
          (node) => node instanceof FieldItemNodeData && node.mapping === fieldItem,
        );
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(screen.getByRole('img', { name: 'Repeating, optional' })).not.toHaveClass(
          'datamapper-marker-field--active-guard',
        );
      });

      it('should show the guarded 0+ badge, not Repeat1, on a copy-of row', () => {
        const { targetDoc, tree, elementItem } = createChoiceRepeatingTarget('RequiredMemberInOptionalChoice');
        const guard = new IfItem(elementItem);
        guard.expression = OPTIONAL_MEMBER_SOURCE;
        elementItem.children.push(guard);
        appendCopyOf(guard, OPTIONAL_MEMBER_SOURCE);

        const { rootRow, renderIndex } = renderTarget(targetDoc, tree);
        expect(renderIndex.isAbsorbed(guard)).toBe(true);
        const row = descendantRow(
          rootRow,
          (node) => node instanceof CopyOfFieldNodeData && node.autoOptionalIfItem === guard,
          'for the guarded copy-of',
        );
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(
          screen.getByRole('img', { name: 'Repeating, optional, written only when its source exists' }),
        ).toHaveClass('datamapper-marker-field--active-guard');
        expect(screen.queryByRole('img', { name: 'Repeating, required' })).not.toBeInTheDocument();
      });

      it('should not add an Opt badge to a required member without a guard', () => {
        const targetDoc = parseMembersDoc(DocumentType.TARGET_BODY);
        const tree = createTargetTree(targetDoc, { ns0: NS_POC });
        const { elementItem, member } = selectTargetChoiceMemberItem(
          targetDoc,
          tree,
          'SingleAlternativeChoice',
          'Only',
        );
        const { fieldItem } = mapField(elementItem, member, OPTIONAL_MEMBER_SOURCE);

        const row = guardedRowWhere(
          targetDoc,
          tree,
          (node) => node instanceof TargetChoiceFieldNodeData && node.mapping === fieldItem,
        );
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(screen.queryByRole('img', { name: 'Optional' })).not.toBeInTheDocument();
        expect(screen.queryByRole('img', { name: /written only when its source exists/ })).not.toBeInTheDocument();
      });

      it('should keep the Repeat1 badge on a required member of a required repeating choice without a guard', () => {
        const { targetDoc, tree, elementItem, member } = createChoiceRepeatingTarget('OptionalMemberInRequiredChoice');
        const { fieldItem } = mapField(elementItem, member, OPTIONAL_MEMBER_SOURCE);

        const row = guardedRowWhere(
          targetDoc,
          tree,
          (node) => node instanceof FieldItemNodeData && node.mapping === fieldItem,
        );
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(screen.getByRole('img', { name: 'Repeating, required' })).toBeInTheDocument();
      });
    });
  });

  describe('occurrence markers from the field cardinality', () => {
    const MARKERS: Record<string, string> = {
      Optional: 'Opt',
      'Repeating, optional': '0+',
      'Repeating, required': '1+',
      'Optional, written only when its source exists': 'Opt',
      'Repeating, optional, written only when its source exists': '0+',
    };

    const markerOf = (nodeData: NodeData): string => {
      const { unmount } = render(<NodeTitle nodeData={nodeData} isDocument={false} rank={0} />);
      const markers = screen
        .queryAllByRole('img')
        .map((element) => MARKERS[element.getAttribute('aria-label') ?? ''])
        .filter((marker) => marker !== undefined);
      unmount();
      return markers.join(',') || 'none';
    };

    const isStep = (row: NodeData, step: string): boolean => {
      const field = VisualizationUtilService.getField(row);
      if (!field) return false;
      return (
        field.wrapperKind === step || field.name === step || (field instanceof JsonSchemaField && field.key === step)
      );
    };

    const rowAt = (start: NodeData, ...steps: string[]): NodeData =>
      steps.reduce((row, step) => rowWhere(row, (child) => isStep(child, step), step), start);

    const sourceRoot = (doc: IDocument): NodeData => documentRows(doc)[0];

    const targetRoot = (doc: IDocument, tree: MappingTree): NodeData => documentRows(doc, tree)[0];

    const createTarget = (doc: XmlSchemaDocument) => {
      const tree = createTargetTree(doc, { ns0: NS_POC });
      const rootItem = MappingService.createFieldItem(tree, doc.fields[0]);
      return { tree, rootItem };
    };

    const perInstanceTargetRow = (elementName: string, memberName: string): NodeData => {
      const doc = parseChoiceRepeatingDoc(DocumentType.TARGET_BODY);
      const { tree, rootItem } = createTarget(doc);
      const elementItem = MappingService.createFieldItem(rootItem, findField(doc, elementName));
      const member = findField(elementItem.field, '__choice__').fields.find(
        (field) => field.name === memberName || field.wrapperKind === memberName,
      );
      if (!member) throw new Error(`No member ${memberName} under ${elementName}`);
      MappingService.createFieldItem(elementItem, member);
      return rowAt(targetRoot(doc, tree), elementName, memberName);
    };

    const selectedTargetRow = (
      doc: XmlSchemaDocument,
      elementName: string,
      wrapperKind: 'choice' | 'abstract',
      memberName: string,
      ...rowPath: string[]
    ): NodeData => {
      const { tree } = createTarget(doc);
      const wrapperRow = rowAt(targetRoot(doc, tree), elementName, wrapperKind);
      const wrapper = VisualizationUtilService.getField(wrapperRow) as IField;
      if (wrapperKind === 'choice') {
        selectChoiceMember(wrapperRow, memberName, tree.namespaceMap);
      } else {
        AbstractFieldService.applyAbstractSubstitution(
          wrapperRow,
          wrapper,
          `ns0:${memberName}`,
          {},
          wrapper,
          tree.namespaceMap,
          true,
        );
      }
      return rowAt(targetRoot(doc, tree), elementName, ...rowPath);
    };

    describe('numeric maxOccurs', () => {
      const x12 = (type: DocumentType) =>
        parseXsdDocument(type, 'X12-850.dfdl.xsd', getX12850DfdlXsd(), { namespaceUri: '', name: 'X12_850' });
      const restriction = (type: DocumentType) =>
        parseXsdDocument(type, 'RestrictionInheritance.xsd', getRestrictionInheritanceXsd(), {
          namespaceUri: 'http://www.example.com/INHERIT',
          name: 'Data',
        });

      it.each([true, false])('should show 0+ on an optional field bounded at 2, source %s', (isSource) => {
        const doc = x12(isSource ? DocumentType.SOURCE_BODY : DocumentType.TARGET_BODY);
        const root = isSource ? sourceRoot(doc) : targetRoot(doc, createTargetTree(doc, {}));
        expect(markerOf(rowAt(root, 'Header', 'N1Loop'))).toBe('0+');
      });

      it.each([true, false])('should show 1+ on a required field bounded at 3, source %s', (isSource) => {
        const doc = restriction(isSource ? DocumentType.SOURCE_BODY : DocumentType.TARGET_BODY);
        const root = isSource ? sourceRoot(doc) : targetRoot(doc, createTargetTree(doc, {}));
        expect(markerOf(rowAt(root, 'optional'))).toBe('1+');
      });

      it('should show 0+ on the add-mapping row of a mapped field bounded at 2', () => {
        const doc = x12(DocumentType.TARGET_BODY);
        const tree = createTargetTree(doc, {});
        const rootItem = MappingService.createFieldItem(tree, doc.fields[0]);
        const headerItem = MappingService.createFieldItem(rootItem, findField(doc, 'Header'));
        MappingService.createFieldItem(headerItem, findField(headerItem.field, 'N1Loop'));

        const addRow = rowWhere(
          rowAt(targetRoot(doc, tree), 'Header'),
          (row) => row instanceof AddMappingNodeData,
          'for the add-mapping row',
        );
        expect((addRow as AddMappingNodeData).field.name).toBe('N1Loop');
        expect(markerOf(addRow)).toBe('0+');
      });
    });

    describe('JSON array', () => {
      it.each([
        ['source', TestUtil.createJSONSourceBodyOrderDoc],
        ['target', TestUtil.createJSONTargetOrderDoc],
      ])('should show 0+ on the array item and keep Opt on the array row, %s', (side, createDoc) => {
        const doc = createDoc();
        const tree = new MappingTree(doc.documentType, doc.documentId, DocumentDefinitionType.JSON_SCHEMA);
        const root = side === 'source' ? sourceRoot(doc) : targetRoot(doc, tree);
        const itemRow = rowAt(root, 'Item');

        expect(markerOf(itemRow)).toBe('Opt');
        expect(markerOf(rowsOf(itemRow)[0])).toBe('0+');
      });
    });

    describe('members of wrappers', () => {
      const sourceRowOf = (parse: (type: DocumentType) => XmlSchemaDocument, ...path: string[]) =>
        rowAt(sourceRoot(parse(DocumentType.SOURCE_BODY)), ...path);

      it.each<[string, string[], string]>([
        [
          'a required member of a required repeating choice',
          ['OptionalMemberInRequiredChoice', 'choice', 'Required'],
          '0+',
        ],
        [
          'an optional member of a required repeating choice',
          ['OptionalMemberInRequiredChoice', 'choice', 'Optional'],
          '0+',
        ],
        [
          'a required member of an optional repeating choice',
          ['RequiredMemberInOptionalChoice', 'choice', 'Required'],
          '0+',
        ],
        ['the sequence row under a repeating choice', ['SequenceInRepeatingChoice', 'choice', 'sequence'], '0+'],
        ['the child of that sequence', ['SequenceInRepeatingChoice', 'choice', 'sequence', 'Key'], '0+'],
        ['a member of a multi-alternative choice', ['SequenceInSingleChoice', 'choice', 'sequence', 'Key'], 'Opt'],
        ['the sequence row in a single choice', ['SequenceInSingleChoice', 'choice', 'sequence'], 'Opt'],
        ['a required unbounded member below an optional choice', ['OptionalSingleChoice', 'choice', 'Lone'], '0+'],
      ])('should show on the source, for %s, the marker %s', (_label, path, expected) => {
        expect(markerOf(sourceRowOf(parseChoiceRepeatingDoc, ...path))).toBe(expected);
      });

      it.each<[string, string[], string]>([
        ['a member of a two-member substitution group', ['RequiredAbstract', 'abstract', 'Apple'], 'Opt'],
        [
          'a substitution member under a ref with minOccurs 0',
          ['OptionalOneMemberAbstract', 'abstract', 'Carrot'],
          'Opt',
        ],
        ['a required member of an optional choice', ['OptionalChoice', 'choice', 'Required'], 'Opt'],
      ])('should show on the source, for %s, the marker %s', (_label, path, expected) => {
        expect(markerOf(sourceRowOf(parseMembersDoc, ...path))).toBe(expected);
      });

      it.each<[string, string, string, string]>([
        ['a required member of a required repeating choice', 'OptionalMemberInRequiredChoice', 'Required', '1+'],
        ['an optional member of a required repeating choice', 'OptionalMemberInRequiredChoice', 'Optional', '0+'],
        ['a required member of an optional repeating choice', 'RequiredMemberInOptionalChoice', 'Required', '0+'],
        ['a required unbounded member below an optional choice', 'OptionalSingleChoice', 'Lone', '0+'],
        ['the sequence row under a repeating choice', 'SequenceInRepeatingChoice', 'sequence', '1+'],
      ])('should show on the target, for %s, the marker %s', (_label, elementName, memberName, expected) => {
        expect(markerOf(perInstanceTargetRow(elementName, memberName))).toBe(expected);
      });

      it('should show 1+ on the target for the child of a sequence under a repeating choice', () => {
        const sequenceRow = perInstanceTargetRow('SequenceInRepeatingChoice', 'sequence');
        expect(markerOf(rowAt(sequenceRow, 'Key'))).toBe('1+');
      });

      it.each<[string, () => NodeData, string]>([
        [
          'a member of a multi-alternative choice',
          () =>
            selectedTargetRow(
              parseChoiceRepeatingDoc(DocumentType.TARGET_BODY),
              'SequenceInSingleChoice',
              'choice',
              'sequence',
              'sequence',
              'Key',
            ),
          'none',
        ],
        [
          'the sequence row in a single choice',
          () =>
            selectedTargetRow(
              parseChoiceRepeatingDoc(DocumentType.TARGET_BODY),
              'SequenceInSingleChoice',
              'choice',
              'sequence',
              'sequence',
            ),
          'none',
        ],
        [
          'a member of a two-member substitution group',
          () =>
            selectedTargetRow(
              parseMembersDoc(DocumentType.TARGET_BODY),
              'RequiredAbstract',
              'abstract',
              'Apple',
              'Apple',
            ),
          'none',
        ],
        [
          'a substitution member under a ref with minOccurs 0',
          () =>
            selectedTargetRow(
              parseMembersDoc(DocumentType.TARGET_BODY),
              'OptionalOneMemberAbstract',
              'abstract',
              'Carrot',
              'Carrot',
            ),
          'Opt',
        ],
        [
          'a required member of an optional choice',
          () =>
            selectedTargetRow(
              parseMembersDoc(DocumentType.TARGET_BODY),
              'OptionalChoice',
              'choice',
              'Required',
              'Required',
            ),
          'Opt',
        ],
      ])('should show on the target, for %s, the marker %s', (_label, createRow, expected) => {
        expect(markerOf(createRow())).toBe(expected);
      });

      it('should show 1+ on an unguarded copy-of row under a required repeating choice', () => {
        const doc = parseChoiceRepeatingDoc(DocumentType.TARGET_BODY);
        const { tree, rootItem } = createTarget(doc);
        const elementItem = MappingService.createFieldItem(rootItem, findField(doc, 'OptionalMemberInRequiredChoice'));
        appendCopyOf(elementItem, OPTIONAL_MEMBER_SOURCE);

        const copyOfRow = descendantRow(
          targetRoot(doc, tree),
          (row) => row instanceof CopyOfFieldNodeData,
          'for the copy-of',
        );
        expect(markerOf(copyOfRow)).toBe('1+');
      });
    });
  });

  describe('copy-of label on FieldNodeTitle', () => {
    const createCopyOfFieldNodeData = () => {
      const targetDoc = TestUtil.createTargetOrderDoc();
      const tree = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, DocumentDefinitionType.XML_SCHEMA);
      const targetDocNodeData = new TargetDocumentNodeData(targetDoc, tree);
      const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNodeData);
      const shipOrderField = (docChildren[0] as FieldNodeData).field;
      const copyOf = new CopyOfSelector(tree);
      tree.children.push(copyOf);
      return new CopyOfFieldNodeData(targetDocNodeData, copyOf, shipOrderField);
    };

    it('should show copy-of label badge on a CopyOfFieldNodeData', () => {
      render(<NodeTitle nodeData={createCopyOfFieldNodeData()} isDocument={false} rank={0} />);

      const badge = screen.getByTestId('field-copy-of-label');
      expect(badge).toBeInTheDocument();
      expect(badge).toHaveTextContent('copy');
    });

    it('should NOT show copy-of label badge on a FieldItemNodeData that holds a copy-of inside its element', () => {
      const targetDoc = TestUtil.createTargetOrderDoc();
      const tree = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, DocumentDefinitionType.XML_SCHEMA);
      const targetDocNodeData = new TargetDocumentNodeData(targetDoc, tree);
      const docChildren = VisualizationService.generateStructuredDocumentChildren(targetDocNodeData);
      const shipOrderFI = new FieldItem(tree, (docChildren[0] as FieldNodeData).field);
      tree.children.push(shipOrderFI);
      shipOrderFI.children.push(new CopyOfSelector(shipOrderFI));

      render(
        <NodeTitle nodeData={new FieldItemNodeData(targetDocNodeData, shipOrderFI)} isDocument={false} rank={0} />,
      );

      expect(screen.queryByTestId('field-copy-of-label')).not.toBeInTheDocument();
    });

    it('should NOT show copy-of label on a plain FieldNodeData without mapping', () => {
      const targetDoc = TestUtil.createTargetOrderDoc();
      const documentNodeData = new DocumentNodeData(targetDoc);
      const shipOrderField = targetDoc.fields[0];
      const fieldNodeData = new FieldNodeData(documentNodeData, shipOrderField);

      render(<NodeTitle nodeData={fieldNodeData} isDocument={false} rank={0} />);

      expect(screen.queryByTestId('field-copy-of-label')).not.toBeInTheDocument();
    });
  });

  describe('value-of label on FieldNodeTitle', () => {
    const createFieldItemNodeData = (fieldName: string | undefined, withValueOf: boolean) => {
      const targetDoc = TestUtil.createTargetOrderDoc();
      const tree = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, DocumentDefinitionType.XML_SCHEMA);
      const targetDocNodeData = new TargetDocumentNodeData(targetDoc, tree);
      const shipOrder = targetDoc.fields[0];
      const field = fieldName ? shipOrder.fields.find((f) => f.name === fieldName)! : shipOrder;
      const fieldItem = new FieldItem(tree, field);
      tree.children.push(fieldItem);
      if (withValueOf) fieldItem.children.push(new ValueOfSelector(fieldItem));
      return new FieldItemNodeData(targetDocNodeData, fieldItem);
    };

    it('should show the value label on a container field that holds a value-of', () => {
      render(<NodeTitle nodeData={createFieldItemNodeData(undefined, true)} isDocument={false} rank={0} />);

      const badge = screen.getByTestId('field-value-of-label');
      expect(badge).toBeInTheDocument();
      expect(badge).toHaveTextContent('value');
    });

    it('should NOT show the value label on a container field without a value-of', () => {
      render(<NodeTitle nodeData={createFieldItemNodeData(undefined, false)} isDocument={false} rank={0} />);

      expect(screen.queryByTestId('field-value-of-label')).not.toBeInTheDocument();
    });

    it('should NOT show the value label on a leaf field that holds a value-of', () => {
      render(<NodeTitle nodeData={createFieldItemNodeData('OrderPerson', true)} isDocument={false} rank={0} />);

      expect(screen.queryByTestId('field-value-of-label')).not.toBeInTheDocument();
    });
  });
});
