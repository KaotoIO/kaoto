import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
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
  ChoiceFieldNodeData,
  CopyOfFieldNodeData,
  DocumentNodeData,
  FieldItemNodeData,
  FieldNodeData,
  MappingNodeData,
  SequenceFieldNodeData,
  TargetDocumentNodeData,
  UnknownMappingNodeData,
} from '../../../models/datamapper/visualization';
import { VisualizationService } from '../../../services/visualization/visualization.service';
import { TestUtil } from '../../../stubs/datamapper/data-mapper';
import { createGuardedCsvCopyOfRow, createGuardedCsvRows } from '../../../stubs/datamapper/target-render-test-helpers';
import { NodeTitle } from './NodeTitle';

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

  it('should render abstract wrapper with Label badge and italic member text', () => {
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

    describe('a declared minimum of 1 on a guarded row', () => {
      // The guard comes from a bound on a wrapper above the field, so the field itself declares minOccurs 1.
      // FieldNodeTitle reads the field at render time, so the minimum is set after the row is built.

      it('should show the guarded Opt badge on a field item row', async () => {
        const user = userEvent.setup();
        const row = createGuardedCsvRows().guardedOptional;
        row.field.minOccurs = 1;
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        const badge = screen.getByRole('img', { name: 'Optional, written only when its source exists' });
        expect(badge).toHaveClass('datamapper-marker-field--active-guard');
        await user.hover(badge);
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Optional guard');
      });

      it('should show the guarded 0+ badge on a field item row whose maximum is unbounded', () => {
        const row = createGuardedCsvRows().guardedOptional;
        row.field.minOccurs = 1;
        row.field.maxOccurs = 'unbounded';
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(
          screen.getByRole('img', { name: 'Repeating, optional, written only when its source exists' }),
        ).toHaveClass('datamapper-marker-field--active-guard');
        expect(screen.queryByRole('img', { name: 'Repeating, required' })).not.toBeInTheDocument();
      });

      it('should show the guarded 0+ badge, not Repeat1, on a copy-of row', () => {
        const row = createGuardedCsvCopyOfRow();
        row.field.minOccurs = 1;
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(
          screen.getByRole('img', { name: 'Repeating, optional, written only when its source exists' }),
        ).toHaveClass('datamapper-marker-field--active-guard');
        expect(screen.queryByRole('img', { name: 'Repeating, required' })).not.toBeInTheDocument();
      });

      it('should not add an Opt badge to a row without a guard', () => {
        const row = createGuardedCsvRows().unguardedOptional;
        row.field.minOccurs = 1;
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(screen.queryByRole('img', { name: 'Optional' })).not.toBeInTheDocument();
        expect(screen.queryByRole('img', { name: /written only when its source exists/ })).not.toBeInTheDocument();
      });

      it('should keep the Repeat1 badge on a row without a guard', () => {
        const row = createGuardedCsvRows().unguardedOptional;
        row.field.minOccurs = 1;
        row.field.maxOccurs = 'unbounded';
        render(<NodeTitle nodeData={row} isDocument={false} rank={0} />);

        expect(screen.getByRole('img', { name: 'Repeating, required' })).toBeInTheDocument();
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
