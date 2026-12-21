import { cloneDeep } from 'lodash';
import { describe, expect, it } from 'vitest';

import {
  BODY_DOCUMENT_ID,
  CreateDocumentResult,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  Types,
} from '../../models/datamapper';
import { IChoiceSelection, IFieldSubstitution, IFieldTypeOverride } from '../../models/datamapper/metadata';
import { NS_XML_SCHEMA } from '../../models/datamapper/standard-namespaces';
import { FieldOverrideVariant } from '../../models/datamapper/types';
import { TestUtil } from '../../stubs/datamapper/data-mapper';
import { SchemaPathService } from '../schema-path.service';
import { DocumentUtilService } from './document-util.service';
import { XmlSchemaField } from './xml-schema/xml-schema-document.model';
import { XmlSchemaDocumentService } from './xml-schema/xml-schema-document.service';
import { XmlSchemaTypesService } from './xml-schema/xml-schema-types.service';

/**
 * Pins the schema-path behaviour that persisted overrides depend on, ahead of the wrapper-kind
 * refactoring. Overrides are addressed by an exact `schemaPath` string, and `getSiblingIndex`
 * numbers wrapper segments by position among same-kind siblings — so both the path format and
 * the parser's child ordering are load-bearing for override restoration, and neither is
 * currently covered. These are characterisation tests: they record what happens today so that
 * a refactor which changes it fails loudly rather than silently.
 *
 * The second half of the file covers what happens once a path stops resolving. An override at a
 * renumbered path is still discarded — resolving it tolerantly is a separate change — but it is
 * no longer discarded in silence, which is what the issue titled "are discarded silently" asks
 * for first.
 */
describe('DocumentUtilService — schema path stability for persisted overrides', () => {
  const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };

  /** The restoration failures of a result, reduced to what identifies each one. */
  const failuresOf = (result: CreateDocumentResult) =>
    (result.overrideRestoration?.failures ?? []).map(({ kind, override, reason }) => ({
      kind,
      schemaPath: override.schemaPath,
      reason,
    }));

  const buildDocWithChoice = () => {
    const doc = TestUtil.createSourceOrderDoc();
    const shipOrder = doc.fields[0];
    const originalChoice = new XmlSchemaField(shipOrder, 'choice', false);
    originalChoice.wrapperKind = 'choice';
    const emailField = new XmlSchemaField(originalChoice, 'email', false);
    emailField.type = Types.String;
    originalChoice.fields = [emailField];
    shipOrder.fields.push(originalChoice);
    return { doc, shipOrder, originalChoice, emailField };
  };

  it('addresses a field inside a choice wrapper with a {choice:N} segment', () => {
    const { originalChoice, emailField } = buildDocWithChoice();

    expect(SchemaPathService.build(originalChoice, namespaceMap)).toBe('/ns0:ShipOrder/{choice:0}');
    expect(SchemaPathService.build(emailField, namespaceMap)).toBe('/ns0:ShipOrder/{choice:0}/email');
  });

  it('renumbers a choice segment when a sibling choice is inserted before it', () => {
    const { shipOrder, originalChoice, emailField } = buildDocWithChoice();

    const insertedChoice = new XmlSchemaField(shipOrder, 'choice', false);
    insertedChoice.wrapperKind = 'choice';
    shipOrder.fields.splice(shipOrder.fields.indexOf(originalChoice), 0, insertedChoice);

    expect(SchemaPathService.build(originalChoice, namespaceMap)).toBe('/ns0:ShipOrder/{choice:1}');
    expect(SchemaPathService.build(emailField, namespaceMap)).toBe('/ns0:ShipOrder/{choice:1}/email');
  });

  it('applies a type override addressed through a choice wrapper segment', () => {
    const { doc, emailField } = buildDocWithChoice();

    const overrides: IFieldTypeOverride[] = [
      {
        schemaPath: SchemaPathService.build(emailField, namespaceMap),
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      },
    ];

    DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

    expect(emailField.type).toBe(Types.Integer);
    expect(emailField.typeOverride).toBe(FieldOverrideVariant.FORCE);
  });

  describe('parsed from real XSDs rather than hand-built fields', () => {
    const xsd = (choices: string) => `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
           xmlns:tns="io.kaoto.datamapper.poc.test"
           targetNamespace="io.kaoto.datamapper.poc.test"
           elementFormDefault="qualified">
  <xs:element name="Root">
    <xs:complexType>
      <xs:sequence>${choices}</xs:sequence>
    </xs:complexType>
  </xs:element>
</xs:schema>`;

    const EMAIL_CHOICE = `
        <xs:choice>
          <xs:element name="email" type="xs:string"/>
          <xs:element name="phone" type="xs:string"/>
        </xs:choice>`;
    const INSERTED_CHOICE = `
        <xs:choice>
          <xs:element name="fax" type="xs:string"/>
          <xs:element name="telex" type="xs:string"/>
        </xs:choice>`;

    const parse = (choices: string) => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'choices.xsd': xsd(choices) },
      );
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      if (result.validationStatus !== 'success' || !result.document) {
        throw new Error(result.errors?.map((e) => e.message).join('; ') ?? 'failed to parse');
      }
      return result.document;
    };

    it('emits choice wrappers in document order, so segment indices follow the schema', () => {
      const wrappersBefore = parse(EMAIL_CHOICE).fields[0].fields.filter((f) => f.wrapperKind === 'choice');
      const wrappersAfter = parse(INSERTED_CHOICE + EMAIL_CHOICE).fields[0].fields.filter(
        (f) => f.wrapperKind === 'choice',
      );

      expect(wrappersBefore).toHaveLength(1);
      expect(wrappersAfter).toHaveLength(2);
      expect(wrappersAfter[0].fields.map((f) => f.name)).toEqual(['fax', 'telex']);
      expect(wrappersAfter[1].fields.map((f) => f.name)).toEqual(['email', 'phone']);
    });
  });

  describe('reporting overrides the schema no longer accommodates', () => {
    const xsd = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
           xmlns:tns="io.kaoto.datamapper.poc.test"
           targetNamespace="io.kaoto.datamapper.poc.test"
           elementFormDefault="qualified">
  <xs:element name="Root">
    <xs:complexType>
      <xs:sequence>${body}</xs:sequence>
    </xs:complexType>
  </xs:element>
</xs:schema>`;

    const EMAIL_CHOICE = `
        <xs:choice>
          <xs:element name="email" type="xs:string"/>
          <xs:element name="phone" type="xs:string"/>
        </xs:choice>`;
    const INSERTED_CHOICE = `
        <xs:choice>
          <xs:element name="fax" type="xs:string"/>
          <xs:element name="telex" type="xs:string"/>
        </xs:choice>`;

    const EMAIL_OVERRIDE: IFieldTypeOverride = {
      schemaPath: '/ns0:Root/{choice:0}/ns0:email',
      type: 'xs:int',
      originalType: 'xs:string',
      variant: FieldOverrideVariant.FORCE,
    };
    const PHONE_SELECTION: IChoiceSelection = { schemaPath: '/ns0:Root/{choice:0}', selectedMemberIndex: 1 };

    /** Rebuilds the document from `body` carrying `overrides`, as reopening the editor would. */
    const reopen = (body: string, overrides: Partial<DocumentDefinition>) => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'choices.xsd': xsd(body) },
      );
      Object.assign(definition, cloneDeep(overrides));

      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition, namespaceMap);
      const choices = result.document!.fields[0].fields.filter((f) => f.wrapperKind === 'choice');
      return { result, choices };
    };

    it('applies overrides unchanged and silently when the schema did not change', () => {
      const { result, choices } = reopen(EMAIL_CHOICE, {
        fieldTypeOverrides: [EMAIL_OVERRIDE],
        choiceSelections: [PHONE_SELECTION],
      });

      expect(choices[0].fields.find((f) => f.name === 'email')!.type).toBe(Types.Integer);
      expect(choices[0].selectedMemberIndex).toBe(1);
      expect(result.validationStatus).toBe('success');
      expect(result.warnings).toBeUndefined();
      expect(failuresOf(result)).toEqual([]);
    });

    it('reports a type override whose choice segment an inserted sibling renumbered', () => {
      // The defect the issue opens with. Resolving the moved path is a later change; what must
      // not happen either way is that the override disappears without a word.
      const { result, choices } = reopen(INSERTED_CHOICE + EMAIL_CHOICE, { fieldTypeOverrides: [EMAIL_OVERRIDE] });

      expect(choices[1].fields.find((f) => f.name === 'email')!.type).toBe(Types.String);
      expect(failuresOf(result)).toEqual([
        { kind: 'typeOverride', schemaPath: EMAIL_OVERRIDE.schemaPath, reason: 'unresolved' },
      ]);
    });

    it('keeps the report out of the schema warnings', () => {
      // Schema warnings are shown when a schema is attached; the report is raised on every open.
      // Mixing them would raise schema warnings on every open too, about nothing that changed.
      const { result } = reopen(INSERTED_CHOICE + EMAIL_CHOICE, { fieldTypeOverrides: [EMAIL_OVERRIDE] });

      expect(result.validationStatus).toBe('success');
      expect(result.warnings).toBeUndefined();
      expect(result.overrideRestoration).toMatchObject({
        documentType: DocumentType.SOURCE_BODY,
        documentId: BODY_DOCUMENT_ID,
      });
    });

    it('carries the unrestored entry itself, so it can be discarded exactly', () => {
      const { result } = reopen(INSERTED_CHOICE + EMAIL_CHOICE, { fieldTypeOverrides: [EMAIL_OVERRIDE] });

      expect(result.overrideRestoration!.failures[0].override).toBe(result.document!.definition.fieldTypeOverrides![0]);
    });

    it('reports a type override whose field the schema no longer has', () => {
      const { result } = reopen(EMAIL_CHOICE, {
        fieldTypeOverrides: [{ ...EMAIL_OVERRIDE, schemaPath: '/ns0:Root/{choice:0}/ns0:pager' }],
      });

      expect(failuresOf(result)).toEqual([
        { kind: 'typeOverride', schemaPath: '/ns0:Root/{choice:0}/ns0:pager', reason: 'unresolved' },
      ]);
    });

    it('reports a type override whose path uses a namespace prefix the document does not register', () => {
      // A second way to end up with an unresolvable path: `matchSegment` fails every element
      // segment when the prefix has no URI in the map.
      const { result, choices } = reopen(EMAIL_CHOICE, {
        fieldTypeOverrides: [{ ...EMAIL_OVERRIDE, schemaPath: '/zzz:Root/{choice:0}/zzz:email' }],
      });

      expect(choices[0].fields.find((f) => f.name === 'email')!.type).toBe(Types.String);
      expect(failuresOf(result)).toEqual([
        { kind: 'typeOverride', schemaPath: '/zzz:Root/{choice:0}/zzz:email', reason: 'unresolved' },
      ]);
    });

    it('reports a type override whose recorded type cannot be read', () => {
      // The swallowed `catch`: the field resolves, the recorded type does not.
      const { result, choices } = reopen(EMAIL_CHOICE, {
        fieldTypeOverrides: [{ ...EMAIL_OVERRIDE, type: 'nope:Missing' }],
      });

      expect(choices[0].fields.find((f) => f.name === 'email')!.type).toBe(Types.String);
      expect(failuresOf(result)).toEqual([
        { kind: 'typeOverride', schemaPath: EMAIL_OVERRIDE.schemaPath, reason: 'unreadableType' },
      ]);
    });

    it('reports a choice selection whose compositor the schema no longer has', () => {
      const { result } = reopen(EMAIL_CHOICE, {
        choiceSelections: [{ ...PHONE_SELECTION, schemaPath: '/ns0:Root/{choice:7}' }],
      });

      expect(failuresOf(result)).toEqual([
        { kind: 'choiceSelection', schemaPath: '/ns0:Root/{choice:7}', reason: 'unresolved' },
      ]);
    });

    it('reports a choice selection whose member the compositor no longer offers as a missing member', () => {
      // The choice is still on the canvas, so "the field is gone" would be wrong.
      const { result, choices } = reopen(EMAIL_CHOICE, {
        choiceSelections: [{ ...PHONE_SELECTION, selectedMemberIndex: 9 }],
      });

      expect(choices[0].selectedMemberIndex).toBeUndefined();
      expect(failuresOf(result)).toEqual([
        { kind: 'choiceSelection', schemaPath: PHONE_SELECTION.schemaPath, reason: 'missingMember' },
      ]);
    });

    it('reports a choice selection whose path uses a namespace prefix the document does not register', () => {
      const { result, choices } = reopen(EMAIL_CHOICE, {
        choiceSelections: [{ ...PHONE_SELECTION, schemaPath: '/zzz:Root/{choice:0}' }],
      });

      expect(choices[0].selectedMemberIndex).toBeUndefined();
      expect(failuresOf(result)).toEqual([
        { kind: 'choiceSelection', schemaPath: '/zzz:Root/{choice:0}', reason: 'unresolved' },
      ]);
    });

    it('reports every unrestored override, however many there are', () => {
      // #3959 asks for each override to be named so it can be reapplied; a renumbered `{choice:N}`
      // with several overrides under it goes past any short cap quickly.
      const paths = ['a', 'b', 'c', 'd', 'e'].map((name) => `/ns0:Root/{choice:0}/ns0:${name}`);
      const { result } = reopen(EMAIL_CHOICE, {
        fieldTypeOverrides: paths.map((schemaPath) => ({ ...EMAIL_OVERRIDE, schemaPath })),
      });

      expect(failuresOf(result).map((failure) => failure.schemaPath)).toEqual(paths);
    });
  });

  describe('reporting substitutions the schema no longer accommodates', () => {
    const xsd = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
           xmlns:tns="io.kaoto.datamapper.poc.test"
           targetNamespace="io.kaoto.datamapper.poc.test"
           elementFormDefault="qualified">
  <xs:element name="Root">
    <xs:complexType>
      <xs:sequence>${body}</xs:sequence>
    </xs:complexType>
  </xs:element>

  <xs:element name="AbstractAnimal" type="xs:string" abstract="true"/>
  <xs:element name="Dog" type="xs:string" substitutionGroup="tns:AbstractAnimal"/>
  <xs:element name="Cat" type="xs:string" substitutionGroup="tns:AbstractAnimal"/>

  <xs:element name="AbstractPlant" type="xs:string" abstract="true"/>
  <xs:element name="Tree" type="xs:string" substitutionGroup="tns:AbstractPlant"/>
</xs:schema>`;

    const ANIMAL_REF = '<xs:element ref="tns:AbstractAnimal"/>';
    const PLANT_REF = '<xs:element ref="tns:AbstractPlant"/>';

    const CAT_SUBSTITUTION: IFieldSubstitution = {
      schemaPath: '/ns0:Root/{abstract:0}',
      name: 'ns0:Cat',
      originalName: 'ns0:AbstractAnimal',
    };

    const reopen = (body: string, substitutions: IFieldSubstitution[]) => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'animals.xsd': xsd(body) },
      );
      definition.fieldSubstitutions = cloneDeep(substitutions);

      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition, namespaceMap);
      const wrappers = result.document!.fields[0].fields.filter((f) => f.wrapperKind === 'abstract');
      return { result, wrappers };
    };

    it('applies a substitution unchanged and silently when the schema did not change', () => {
      const { result, wrappers } = reopen(ANIMAL_REF, [CAT_SUBSTITUTION]);

      expect(wrappers[0].selectedMemberQName?.getLocalPart()).toBe('Cat');
      expect(result.validationStatus).toBe('success');
      expect(result.warnings).toBeUndefined();
      expect(failuresOf(result)).toEqual([]);
    });

    it('reports a substitution whose recorded substitute the schema no longer offers', () => {
      // `{abstract:0}` now names the plant wrapper, which has never heard of a cat.
      const { result, wrappers } = reopen(PLANT_REF + ANIMAL_REF, [CAT_SUBSTITUTION]);

      expect(wrappers[0].selectedMemberQName).toBeUndefined();
      expect(wrappers[1].selectedMemberQName).toBeUndefined();
      expect(failuresOf(result)).toEqual([
        { kind: 'substitution', schemaPath: CAT_SUBSTITUTION.schemaPath, reason: 'unknownSubstitute' },
      ]);
    });

    it('reports a substitution whose abstract element the schema no longer has', () => {
      const { result, wrappers } = reopen(ANIMAL_REF, [{ ...CAT_SUBSTITUTION, schemaPath: '/ns0:Root/{abstract:3}' }]);

      expect(wrappers[0].selectedMemberQName).toBeUndefined();
      expect(failuresOf(result)).toEqual([
        { kind: 'substitution', schemaPath: '/ns0:Root/{abstract:3}', reason: 'unresolved' },
      ]);
    });

    it('reports a substitution whose path uses a namespace prefix the document does not register', () => {
      const { result, wrappers } = reopen(ANIMAL_REF, [{ ...CAT_SUBSTITUTION, schemaPath: '/zzz:Root/{abstract:0}' }]);

      expect(wrappers[0].selectedMemberQName).toBeUndefined();
      expect(failuresOf(result)).toEqual([
        { kind: 'substitution', schemaPath: '/zzz:Root/{abstract:0}', reason: 'unresolved' },
      ]);
    });
  });
});
