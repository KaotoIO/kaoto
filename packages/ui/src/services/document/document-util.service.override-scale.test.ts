import { describe, expect, it } from 'vitest';

import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  Types,
} from '../../models/datamapper';
import { IChoiceSelection, IFieldTypeOverride } from '../../models/datamapper/metadata';
import { NS_XML_SCHEMA } from '../../models/datamapper/standard-namespaces';
import { FieldOverrideVariant } from '../../models/datamapper/types';
import { computeSchemaFingerprint } from '../schema-fingerprint';
import { XmlSchemaDocumentService } from './xml-schema/xml-schema-document.service';

/**
 * Restoring an override falls back to a tolerant search whenever the stored path does not match
 * as written, and that search widens across every synthetic wrapper it can reach. On a schema with
 * hundreds of compositors that is the shape most likely to get expensive, so it is exercised here
 * at a size real schemas reach — and in the worst case, where the schema is not trusted and every
 * single override has to be verified.
 *
 * Deliberately not a wall-clock assertion: CI timings are noisy, and a flaky performance test gets
 * disabled rather than fixed. What is pinned is that the work stays bounded and correct at scale.
 */
describe('DocumentUtilService — restoring overrides at schema scale', () => {
  const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
  const COMPOSITOR_COUNT = 200;

  /** A schema with many sibling compositors, each holding two distinctly named members. */
  const buildXsd = (compositorCount: number, extraLeadingCompositor: boolean) => {
    const compositors = Array.from(
      { length: compositorCount },
      (_unused, index) => `
        <xs:choice>
          <xs:element name="primary${index}" type="xs:string"/>
          <xs:element name="secondary${index}" type="xs:string"/>
        </xs:choice>`,
    );
    if (extraLeadingCompositor) {
      compositors.unshift(`
        <xs:choice>
          <xs:element name="inserted" type="xs:string"/>
        </xs:choice>`);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
           xmlns:tns="io.kaoto.datamapper.poc.test"
           targetNamespace="io.kaoto.datamapper.poc.test"
           elementFormDefault="qualified">
  <xs:element name="Root">
    <xs:complexType>
      <xs:sequence>${compositors.join('')}</xs:sequence>
    </xs:complexType>
  </xs:element>
</xs:schema>`;
  };

  const buildOverrides = (compositorCount: number) => {
    const fieldTypeOverrides: IFieldTypeOverride[] = [];
    const choiceSelections: IChoiceSelection[] = [];
    for (let index = 0; index < compositorCount; index++) {
      fieldTypeOverrides.push({
        schemaPath: `/ns0:Root/{choice:${index}}/ns0:primary${index}`,
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      });
      choiceSelections.push({
        schemaPath: `/ns0:Root/{choice:${index}}`,
        selectedMemberIndex: 1,
        selectedMemberName: `ns0:secondary${index}`,
      });
    }
    return { fieldTypeOverrides, choiceSelections };
  };

  /** Rebuilds the document the way reopening the editor does. */
  const reopen = (body: string, overrides: Partial<DocumentDefinition>, savedAgainst: string) => {
    const definition = new DocumentDefinition(
      DocumentType.SOURCE_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      { 'scale.xsd': body },
    );
    Object.assign(definition, overrides);
    definition.schemaFingerprint = computeSchemaFingerprint({ 'scale.xsd': savedAgainst });
    return XmlSchemaDocumentService.createXmlSchemaDocument(definition, namespaceMap);
  };

  it('restores every override when an inserted compositor renumbered all of them', () => {
    const savedAgainst = buildXsd(COMPOSITOR_COUNT, false);
    const edited = buildXsd(COMPOSITOR_COUNT, true);
    const overrides = buildOverrides(COMPOSITOR_COUNT);

    const result = reopen(edited, overrides, savedAgainst);

    const choices = result.document!.fields[0].fields.filter((field) => field.wrapperKind === 'choice');
    expect(choices).toHaveLength(COMPOSITOR_COUNT + 1);

    // Every stored path is off by one after the insertion, and every one of them is found again
    // at its new index — member names make each compositor identifiable.
    for (let index = 0; index < COMPOSITOR_COUNT; index++) {
      const compositor = choices[index + 1];
      expect(compositor.fields.find((field) => field.name === `primary${index}`)!.type).toBe(Types.Integer);
      expect(compositor.selectedMemberIndex).toBe(1);
    }

    // The compositor that did the renumbering must not have been configured along the way.
    expect(choices[0].selectedMemberIndex).toBeUndefined();
    expect(choices[0].fields[0].typeOverride).toBe(FieldOverrideVariant.NONE);

    const healedDefinition = result.documentDefinition!;
    expect(healedDefinition.choiceSelections![0].schemaPath).toBe('/ns0:Root/{choice:1}');
    expect(healedDefinition.fieldTypeOverrides![0].schemaPath).toBe('/ns0:Root/{choice:1}/ns0:primary0');
  });

  it('leaves a trusted schema on the exact path, with no warnings to show for it', () => {
    const body = buildXsd(COMPOSITOR_COUNT, false);
    const overrides = buildOverrides(COMPOSITOR_COUNT);

    const result = reopen(body, overrides, body);

    expect(result.validationStatus).toBe('success');
    expect(result.warnings).toBeUndefined();
    const choices = result.document!.fields[0].fields.filter((field) => field.wrapperKind === 'choice');
    expect(choices[COMPOSITOR_COUNT - 1].selectedMemberIndex).toBe(1);
  });
});
