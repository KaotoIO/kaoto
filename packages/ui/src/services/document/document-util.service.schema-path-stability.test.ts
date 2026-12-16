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
import { computeSchemaFingerprint } from '../schema-fingerprint';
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
 * The second half of the file covers what happens once a path stops resolving as written: an
 * override is either found at its new location and reported as moved, or left unapplied and
 * reported with the reason. Neither happens in silence, which is what the issue titled "are
 * discarded silently" asks for.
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

  /** The overrides a result restored at a new location, as moved from and to. */
  const relocatedOf = (result: CreateDocumentResult) =>
    (result.overrideRestoration?.relocated ?? []).map(({ kind, override, from }) => ({
      kind,
      from,
      to: override.schemaPath,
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

  /**
   * The defect this fixture was built to pin: a schema edit renumbers a `{choice:N}` segment, and
   * the persisted overrides addressed through it are either dropped or — worse — applied to the
   * compositor that took the old index. Restoring the configuration is the goal; refusing to
   * restore it is the acceptable answer when the right field cannot be identified. Quietly
   * configuring a field the user never touched is not, so every case below asserts which of the
   * three happened, and that nothing happens silently.
   */
  describe('restoring overrides after the schema shifted around them', () => {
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
    const COLLIDING_CHOICE = `
        <xs:choice>
          <xs:element name="email" type="xs:string"/>
          <xs:element name="fax" type="xs:string"/>
        </xs:choice>`;

    const EMAIL_OVERRIDE: IFieldTypeOverride = {
      schemaPath: '/ns0:Root/{choice:0}/ns0:email',
      type: 'xs:int',
      originalType: 'xs:string',
      variant: FieldOverrideVariant.FORCE,
    };
    const PHONE_SELECTION: IChoiceSelection = {
      schemaPath: '/ns0:Root/{choice:0}',
      selectedMemberIndex: 1,
      // Namespace-qualified, as `describeMember` records it for a member of a qualified schema.
      selectedMemberName: 'ns0:phone',
    };

    /**
     * Rebuilds the document from `body`, as reopening the editor would, carrying overrides that
     * were persisted against `savedAgainst` — so the fingerprint recorded at save time is the one
     * a real save would have written.
     */
    const reopen = (
      body: string,
      overrides: Partial<DocumentDefinition>,
      /** The schema the overrides were saved against; `null` for a document saved before
       *  fingerprints were recorded, which cannot prove its schema either way. */
      savedAgainst: string | null = body,
    ) => {
      const definitionFiles = { 'choices.xsd': xsd(body) };
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        definitionFiles,
      );
      Object.assign(definition, cloneDeep(overrides));
      definition.schemaFingerprint =
        savedAgainst === null ? undefined : computeSchemaFingerprint({ 'choices.xsd': xsd(savedAgainst) });

      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition, namespaceMap);
      const choices = result.document!.fields[0].fields.filter((f) => f.wrapperKind === 'choice');
      return { result, choices };
    };

    it('restores a type override whose choice segment was renumbered by an inserted sibling', () => {
      const { result, choices } = reopen(
        INSERTED_CHOICE + EMAIL_CHOICE,
        { fieldTypeOverrides: [EMAIL_OVERRIDE] },
        EMAIL_CHOICE,
      );

      const email = choices[1].fields.find((f) => f.name === 'email')!;
      expect(email.type).toBe(Types.Integer);
      expect(email.typeOverride).toBe(FieldOverrideVariant.FORCE);
      // The untouched compositor must not have been configured on the way.
      expect(choices[0].fields.every((f) => f.typeOverride === FieldOverrideVariant.NONE)).toBe(true);
      // The new location is recorded, so the path stops drifting further on the next save.
      expect(result.documentDefinition!.fieldTypeOverrides![0].schemaPath).toBe('/ns0:Root/{choice:1}/ns0:email');
      // Applied, but on a field the user has not confirmed, so it is reported as moved.
      expect(relocatedOf(result)).toEqual([
        { kind: 'typeOverride', from: EMAIL_OVERRIDE.schemaPath, to: '/ns0:Root/{choice:1}/ns0:email' },
      ]);
      expect(failuresOf(result)).toEqual([]);
    });

    it('carries the relocated entry itself, so saving it records the new location', () => {
      const { result } = reopen(INSERTED_CHOICE + EMAIL_CHOICE, { fieldTypeOverrides: [EMAIL_OVERRIDE] }, EMAIL_CHOICE);

      expect(result.overrideRestoration!.relocated[0].override).toBe(
        result.document!.definition.fieldTypeOverrides![0],
      );
    });

    it('restores a choice selection whose segment was renumbered, in the choice that owns the member', () => {
      const { result, choices } = reopen(
        INSERTED_CHOICE + EMAIL_CHOICE,
        { choiceSelections: [PHONE_SELECTION] },
        EMAIL_CHOICE,
      );

      expect(choices[1].selectedMemberIndex).toBe(1);
      // Reproduces the reported defect in reverse: the inserted compositor took the old index and
      // used to end up with a member the user never selected.
      expect(choices[0].selectedMemberIndex).toBeUndefined();
      expect(result.documentDefinition!.choiceSelections![0].schemaPath).toBe('/ns0:Root/{choice:1}');
      expect(relocatedOf(result)).toEqual([
        { kind: 'choiceSelection', from: PHONE_SELECTION.schemaPath, to: '/ns0:Root/{choice:1}' },
      ]);
    });

    it('refuses to apply a type override when the renumbered path matches two fields', () => {
      const { result, choices } = reopen(
        COLLIDING_CHOICE + EMAIL_CHOICE,
        { fieldTypeOverrides: [EMAIL_OVERRIDE] },
        EMAIL_CHOICE,
      );

      // Both compositors hold an `email`, and nothing recorded says which one it was. Configuring
      // either would be a guess the user cannot see, so neither is touched.
      for (const choice of choices) {
        expect(choice.fields.find((f) => f.name === 'email')!.type).toBe(Types.String);
      }
      expect(failuresOf(result)).toEqual([
        { kind: 'typeOverride', schemaPath: EMAIL_OVERRIDE.schemaPath, reason: 'ambiguous' },
      ]);
    });

    it('reports a type override whose field the schema no longer has', () => {
      const { result } = reopen(
        EMAIL_CHOICE,
        {
          fieldTypeOverrides: [{ ...EMAIL_OVERRIDE, schemaPath: '/ns0:Root/{choice:0}/ns0:pager' }],
        },
        INSERTED_CHOICE,
      );

      expect(failuresOf(result)).toEqual([
        { kind: 'typeOverride', schemaPath: '/ns0:Root/{choice:0}/ns0:pager', reason: 'unresolved' },
      ]);
    });

    it('keeps the report out of the schema warnings', () => {
      // Schema warnings are shown when a schema is attached; the report is raised on every open.
      // Mixing them would raise schema warnings on every open too, about nothing that changed.
      const { result } = reopen(EMAIL_CHOICE, {
        fieldTypeOverrides: [{ ...EMAIL_OVERRIDE, schemaPath: '/ns0:Root/{choice:0}/ns0:pager' }],
      });

      expect(result.validationStatus).toBe('success');
      expect(result.warnings).toBeUndefined();
      expect(result.overrideRestoration).toMatchObject({
        documentType: DocumentType.SOURCE_BODY,
        documentId: BODY_DOCUMENT_ID,
      });
    });

    it('carries the unrestored entry itself, so it can be discarded exactly', () => {
      const { result } = reopen(EMAIL_CHOICE, {
        fieldTypeOverrides: [{ ...EMAIL_OVERRIDE, schemaPath: '/ns0:Root/{choice:0}/ns0:pager' }],
      });

      expect(result.overrideRestoration!.failures[0].override).toBe(result.document!.definition.fieldTypeOverrides![0]);
    });

    it('reports a type override whose path uses a namespace prefix the document does not register', () => {
      // A second way to end up with an unresolvable path, and the one the original `catch` hid:
      // `matchSegment` fails every element segment when the prefix has no URI in the map.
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
      const { result, choices } = reopen(
        EMAIL_CHOICE,
        { fieldTypeOverrides: [{ ...EMAIL_OVERRIDE, type: 'nope:Missing' }] },
        INSERTED_CHOICE,
      );

      expect(choices[0].fields.find((f) => f.name === 'email')!.type).toBe(Types.String);
      expect(failuresOf(result)).toEqual([
        { kind: 'typeOverride', schemaPath: EMAIL_OVERRIDE.schemaPath, reason: 'unreadableType' },
      ]);
    });

    it('applies overrides unchanged and silently when the schema did not change', () => {
      const { result, choices } = reopen(EMAIL_CHOICE, {
        fieldTypeOverrides: [EMAIL_OVERRIDE],
        choiceSelections: [PHONE_SELECTION],
      });

      expect(choices[0].fields.find((f) => f.name === 'email')!.type).toBe(Types.Integer);
      expect(choices[0].selectedMemberIndex).toBe(1);
      expect(result.validationStatus).toBe('success');
      expect(result.warnings).toBeUndefined();
      expect(result.overrideRestoration).toMatchObject({ failures: [], relocated: [] });
      expect(result.documentDefinition!.fieldTypeOverrides![0].schemaPath).toBe(EMAIL_OVERRIDE.schemaPath);
    });

    it('still applies an exact match on an unchanged schema that holds two identical compositors', () => {
      // Two compositors both offering `email` is ambiguous only once something moved. Without an
      // edit the stored index is still authoritative, and flagging it would punish a healthy file.
      const { result, choices } = reopen(COLLIDING_CHOICE + EMAIL_CHOICE, { fieldTypeOverrides: [EMAIL_OVERRIDE] });

      expect(choices[0].fields.find((f) => f.name === 'email')!.type).toBe(Types.Integer);
      expect(result.validationStatus).toBe('success');
    });

    it('picks the member by name when it moved within its own choice', () => {
      const reordered = `
        <xs:choice>
          <xs:element name="phone" type="xs:string"/>
          <xs:element name="email" type="xs:string"/>
        </xs:choice>`;
      const { choices } = reopen(reordered, { choiceSelections: [PHONE_SELECTION] }, EMAIL_CHOICE);

      // Index 1 is now `email`; the recorded descriptor keeps the selection on `phone`.
      expect(choices[0].selectedMemberIndex).toBe(0);
    });

    it('refuses to apply a choice selection when two compositors now hold the member', () => {
      const { result, choices } = reopen(
        EMAIL_CHOICE + EMAIL_CHOICE,
        { choiceSelections: [PHONE_SELECTION] },
        EMAIL_CHOICE,
      );

      expect(choices.map((choice) => choice.selectedMemberIndex)).toEqual([undefined, undefined]);
      expect(failuresOf(result)).toEqual([
        { kind: 'choiceSelection', schemaPath: PHONE_SELECTION.schemaPath, reason: 'ambiguous' },
      ]);
    });

    it('takes back two choice selections that now resolve to one compositor', () => {
      // Saved against two compositors; one is gone, and both records find the survivor. The
      // second one finds it already selected by the first, which is no proof they agree.
      const { result, choices } = reopen(
        EMAIL_CHOICE,
        {
          choiceSelections: [PHONE_SELECTION, { ...PHONE_SELECTION, schemaPath: '/ns0:Root/{choice:1}' }],
        },
        EMAIL_CHOICE + EMAIL_CHOICE,
      );

      expect(choices[0].selectedMemberIndex).toBeUndefined();
      expect(failuresOf(result)).toEqual([
        { kind: 'choiceSelection', schemaPath: '/ns0:Root/{choice:0}', reason: 'conflict' },
        { kind: 'choiceSelection', schemaPath: '/ns0:Root/{choice:1}', reason: 'conflict' },
      ]);
      expect(relocatedOf(result)).toEqual([]);
    });

    it('reports a choice selection whose compositor the schema no longer has', () => {
      const withoutChoice = '<xs:element name="email" type="xs:string"/>';
      const { result } = reopen(withoutChoice, { choiceSelections: [PHONE_SELECTION] }, EMAIL_CHOICE);

      expect(failuresOf(result)).toEqual([
        { kind: 'choiceSelection', schemaPath: PHONE_SELECTION.schemaPath, reason: 'unresolved' },
      ]);
    });

    it('reports a choice selection whose member the compositor no longer offers as a missing member', () => {
      // The choice is still on the canvas, so "the field is gone" would be wrong.
      const { result, choices } = reopen(EMAIL_CHOICE, {
        choiceSelections: [{ ...PHONE_SELECTION, selectedMemberName: 'ns0:pager' }],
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

    /**
     * Documents saved before fingerprints existed cannot show that their schema is the one their
     * paths were recorded against. Treating that as "unchanged" would leave the misplacement hole
     * open for every file in the wild, so they are verified like any other — which costs them the
     * restorations that verification cannot vouch for, once.
     */
    describe('a document that predates fingerprints', () => {
      const LEGACY_SELECTION: IChoiceSelection = { schemaPath: '/ns0:Root/{choice:0}', selectedMemberIndex: 1 };

      it('applies a descriptor-less selection where the path still matches exactly', () => {
        // There is nothing here to verify the compositor against, and searching anyway would call
        // every document with sibling compositors ambiguous — withholding correct selections in
        // the name of a check that cannot be performed. The stored index stays authoritative.
        const { result, choices } = reopen(
          INSERTED_CHOICE + EMAIL_CHOICE,
          { choiceSelections: [LEGACY_SELECTION] },
          null,
        );

        expect(choices[0].selectedMemberIndex).toBe(1);
        expect(result.validationStatus).toBe('success');
      });

      it('gives a descriptor-less selection a descriptor once the schema vouched for it', () => {
        // Which is what closes the gap: from the next save on, the selection can be verified and
        // the document takes the same protected path as one written today.
        const { result } = reopen(EMAIL_CHOICE, { choiceSelections: [LEGACY_SELECTION] });

        expect(result.documentDefinition!.choiceSelections![0].selectedMemberName).toBe('ns0:phone');
      });

      it('does not write a descriptor for a match nothing verified', () => {
        // On an unproven schema a descriptor-less selection is applied by index alone. Recording
        // a descriptor for whatever that index hit would promote the guess into the identity
        // every later load trusts — cementing the residual gap instead of leaving it open.
        const { result } = reopen(
          INSERTED_CHOICE + EMAIL_CHOICE,
          { choiceSelections: [LEGACY_SELECTION] },
          EMAIL_CHOICE,
        );

        expect(result.documentDefinition!.choiceSelections![0].selectedMemberName).toBeUndefined();
      });

      it('still takes a descriptor-less index at face value after a schema edit — the residual gap', () => {
        // Characterisation, not endorsement. `{choice:0}` now names the inserted compositor, and
        // with no descriptor nothing contradicts it, so `telex` is selected although the user
        // chose `phone`. This is the one case the fix does not cover. It is deliberately not
        // written back: cementing a descriptor for a match nothing verified would turn a repeated
        // mistake into a permanent one.
        const { result, choices } = reopen(
          INSERTED_CHOICE + EMAIL_CHOICE,
          { choiceSelections: [LEGACY_SELECTION] },
          EMAIL_CHOICE,
        );

        expect(choices[0].fields[1].name).toBe('telex');
        expect(choices[0].selectedMemberIndex).toBe(1);
        expect(result.documentDefinition!.choiceSelections![0].selectedMemberName).toBeUndefined();
      });

      it('still restores what verification can vouch for', () => {
        // A type override's path ends in an element name, which identifies it on its own — so a
        // missing fingerprint costs these nothing as long as the name is unambiguous.
        const { result, choices } = reopen(
          INSERTED_CHOICE + EMAIL_CHOICE,
          { fieldTypeOverrides: [EMAIL_OVERRIDE] },
          null,
        );

        expect(choices[1].fields.find((f) => f.name === 'email')!.type).toBe(Types.Integer);
        expect(relocatedOf(result)).toEqual([
          { kind: 'typeOverride', from: EMAIL_OVERRIDE.schemaPath, to: '/ns0:Root/{choice:1}/ns0:email' },
        ]);
      });
    });

    it('finds a field through a wrapper the persisted path predates', () => {
      // The shape #3913 produces: the parser starts emitting a wrapper above fields that had none,
      // so every stored path is suddenly one segment short.
      const { result, choices } = reopen(
        `<xs:choice><xs:sequence>${EMAIL_CHOICE}</xs:sequence></xs:choice>`,
        { fieldTypeOverrides: [EMAIL_OVERRIDE] },
        EMAIL_CHOICE,
      );

      const nested = choices[0].fields[0].fields.find((f) => f.wrapperKind === 'choice')!;
      expect(nested.fields.find((f) => f.name === 'email')!.type).toBe(Types.Integer);
      expect(relocatedOf(result)).toHaveLength(1);
    });
  });

  /**
   * The third override kind. Its path ends at an abstract wrapper, whose `{abstract:N}` index is
   * renumbered by the same mechanism as a choice — but unlike a choice selection it carries its
   * own identity evidence, because a wrapper that does not offer the recorded substitute cannot
   * be the one it was saved against.
   */
  describe('restoring substitutions after the schema shifted around them', () => {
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

    const reopen = (body: string, substitutions: IFieldSubstitution[], savedAgainst: string = body) => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'animals.xsd': xsd(body) },
      );
      definition.fieldSubstitutions = cloneDeep(substitutions);
      definition.schemaFingerprint = computeSchemaFingerprint({ 'animals.xsd': xsd(savedAgainst) });

      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition, namespaceMap);
      const wrappers = result.document!.fields[0].fields.filter((f) => f.wrapperKind === 'abstract');
      return { result, wrappers };
    };

    it('applies a substitution unchanged and silently when the schema did not change', () => {
      const { result, wrappers } = reopen(ANIMAL_REF, [CAT_SUBSTITUTION]);

      expect(wrappers[0].selectedMemberQName?.getLocalPart()).toBe('Cat');
      expect(result.validationStatus).toBe('success');
      expect(result.overrideRestoration).toMatchObject({ failures: [], relocated: [] });
    });

    it('restores a substitution whose abstract segment was renumbered by an inserted sibling', () => {
      const { result, wrappers } = reopen(PLANT_REF + ANIMAL_REF, [CAT_SUBSTITUTION], ANIMAL_REF);

      // `{abstract:0}` now names the plant wrapper, which offers no `Cat` — so the animal wrapper
      // that does is the one the substitution was recorded against.
      expect(wrappers[0].selectedMemberQName).toBeUndefined();
      expect(wrappers[1].selectedMemberQName?.getLocalPart()).toBe('Cat');
      expect(result.documentDefinition!.fieldSubstitutions![0].schemaPath).toBe('/ns0:Root/{abstract:1}');
      expect(relocatedOf(result)).toEqual([
        { kind: 'substitution', from: CAT_SUBSTITUTION.schemaPath, to: '/ns0:Root/{abstract:1}' },
      ]);
    });

    it('refuses to apply a substitution when two wrappers now offer the substitute', () => {
      const { result, wrappers } = reopen(ANIMAL_REF + ANIMAL_REF, [CAT_SUBSTITUTION], ANIMAL_REF);

      expect(wrappers.map((wrapper) => wrapper.selectedMemberQName)).toEqual([undefined, undefined]);
      expect(failuresOf(result)).toEqual([
        { kind: 'substitution', schemaPath: CAT_SUBSTITUTION.schemaPath, reason: 'ambiguous' },
      ]);
    });

    it('reports a substitution whose recorded substitute the schema no longer offers', () => {
      const { result, wrappers } = reopen(ANIMAL_REF, [{ ...CAT_SUBSTITUTION, name: 'ns0:Zebra' }], PLANT_REF);

      expect(wrappers[0].selectedMemberQName).toBeUndefined();
      expect(failuresOf(result)).toEqual([
        { kind: 'substitution', schemaPath: CAT_SUBSTITUTION.schemaPath, reason: 'unknownSubstitute' },
      ]);
    });

    it('reports a substitution whose abstract element the schema no longer has', () => {
      // Under an element that is gone: a renumbered `{abstract:N}` alone would be found again, but
      // an element segment that does not match is never guessed around.
      const schemaPath = '/ns0:Root/ns0:Pets/{abstract:0}';
      const { result, wrappers } = reopen(ANIMAL_REF, [{ ...CAT_SUBSTITUTION, schemaPath }]);

      expect(wrappers[0].selectedMemberQName).toBeUndefined();
      expect(failuresOf(result)).toEqual([{ kind: 'substitution', schemaPath, reason: 'unresolved' }]);
    });

    it('reports a substitution whose path uses a namespace prefix the document does not register', () => {
      const { result, wrappers } = reopen(ANIMAL_REF, [{ ...CAT_SUBSTITUTION, schemaPath: '/zzz:Root/{abstract:0}' }]);

      expect(wrappers[0].selectedMemberQName).toBeUndefined();
      expect(failuresOf(result)).toEqual([
        { kind: 'substitution', schemaPath: '/zzz:Root/{abstract:0}', reason: 'unresolved' },
      ]);
    });
  });

  /**
   * `invalidateDescendants` prunes by string prefix, so healing has to leave the definition
   * internally consistent: if a parent's path were rewritten while a descendant kept the old one,
   * the prefix would stop matching and stale descendants would survive every later invalidation.
   */
  describe('healed paths stay consistent with prefix-based invalidation', () => {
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

    it('rewrites an ancestor and its descendant to the same new prefix', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'choices.xsd': xsd(INSERTED_CHOICE + EMAIL_CHOICE) },
      );
      definition.choiceSelections = [
        { schemaPath: '/ns0:Root/{choice:0}', selectedMemberIndex: 0, selectedMemberName: 'ns0:email' },
      ];
      definition.fieldTypeOverrides = [
        {
          schemaPath: '/ns0:Root/{choice:0}/ns0:email',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];
      definition.schemaFingerprint = computeSchemaFingerprint({ 'choices.xsd': xsd(EMAIL_CHOICE) });

      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition, namespaceMap);
      const healedDefinition = result.documentDefinition!;

      const selectionPath = healedDefinition.choiceSelections![0].schemaPath;
      const overridePath = healedDefinition.fieldTypeOverrides![0].schemaPath;
      expect(selectionPath).toBe('/ns0:Root/{choice:1}');
      expect(overridePath).toBe('/ns0:Root/{choice:1}/ns0:email');
      expect(overridePath.startsWith(`${selectionPath}/`)).toBe(true);

      // The point of the two assertions above: invalidation keyed on the healed ancestor still
      // reaches the healed descendant.
      DocumentUtilService.invalidateDescendants(result.document!, selectionPath);
      expect(healedDefinition.fieldTypeOverrides).toHaveLength(0);
      expect(healedDefinition.choiceSelections).toHaveLength(1);
    });
  });

  /** Regressions for defects found reviewing this change. Each one was reachable before its fix. */
  describe('review regressions', () => {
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

    const build = (body: string, overrides: Partial<DocumentDefinition>, savedAgainst: string | null = body) => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'review.xsd': xsd(body) },
      );
      Object.assign(definition, cloneDeep(overrides));
      definition.schemaFingerprint =
        savedAgainst === null ? undefined : computeSchemaFingerprint({ 'review.xsd': xsd(savedAgainst) });
      return XmlSchemaDocumentService.createXmlSchemaDocument(definition, namespaceMap);
    };

    // A choice whose branches are sequences — a mainstream XSD idiom. Each branch becomes its own
    // `wrapperKind: 'sequence'` field, so a kind-only descriptor would describe them all alike.
    const FAX_BRANCH = `
        <xs:choice>
          <xs:sequence>
            <xs:element name="fax" type="xs:string"/>
          </xs:sequence>
          <xs:sequence>
            <xs:element name="pager" type="xs:string"/>
          </xs:sequence>
        </xs:choice>`;
    const EMAIL_BRANCH = `
        <xs:choice>
          <xs:sequence>
            <xs:element name="email" type="xs:string"/>
          </xs:sequence>
        </xs:choice>`;

    it('tells sequence branches apart, instead of healing a selection onto a foreign one', () => {
      // Saved against the second compositor; then that compositor is deleted. A descriptor of
      // `{sequence}` alone would match the surviving compositor's first branch and select `fax`
      // as though it were the user's `email`.
      const { document, documentDefinition } = build(
        FAX_BRANCH,
        {
          choiceSelections: [
            {
              schemaPath: '/ns0:Root/{choice:1}',
              selectedMemberIndex: 0,
              selectedMemberName: SchemaPathService.describeMember(
                build(EMAIL_BRANCH, {}).document!.fields[0].fields.find((f) => f.wrapperKind === 'choice')!.fields[0],
                { ...namespaceMap },
              ),
            },
          ],
        },
        FAX_BRANCH + EMAIL_BRANCH,
      );

      const choices = document!.fields[0].fields.filter((f) => f.wrapperKind === 'choice');
      expect(choices).toHaveLength(1);
      expect(choices[0].selectedMemberIndex).toBeUndefined();
      expect(documentDefinition!.choiceSelections?.some((s) => s.unverified)).toBe(true);
    });

    it('follows the member descriptor when a branch shifted within its own choice', () => {
      const shifted = `
        <xs:choice>
          <xs:sequence>
            <xs:element name="pager" type="xs:string"/>
          </xs:sequence>
          <xs:sequence>
            <xs:element name="fax" type="xs:string"/>
          </xs:sequence>
        </xs:choice>`;
      const faxBranch = build(FAX_BRANCH, {}).document!.fields[0].fields[0].fields[0];

      const { document } = build(
        shifted,
        {
          choiceSelections: [
            {
              schemaPath: '/ns0:Root/{choice:0}',
              selectedMemberIndex: 0,
              selectedMemberName: SchemaPathService.describeMember(faxBranch, { ...namespaceMap }),
            },
          ],
        },
        FAX_BRANCH,
      );

      // `fax` moved from index 0 to index 1; the descriptor follows it rather than selecting
      // whatever now sits at the recorded index.
      const choice = document!.fields[0].fields.find((f) => f.wrapperKind === 'choice')!;
      expect(choice.selectedMemberIndex).toBe(1);
    });

    it('does not overwrite a sibling record when a selection heals to a lower index', () => {
      const TWO_CHOICES = `
        <xs:choice>
          <xs:element name="fax" type="xs:string"/>
        </xs:choice>
        <xs:choice>
          <xs:element name="email" type="xs:string"/>
        </xs:choice>`;
      // The first compositor is gone, so the second one's path heals downwards, onto the path the
      // first record still holds. Keying the write by that path would overwrite the first record.
      const { documentDefinition } = build(
        `<xs:choice><xs:element name="email" type="xs:string"/></xs:choice>`,
        {
          choiceSelections: [
            { schemaPath: '/ns0:Root/{choice:0}', selectedMemberIndex: 0, selectedMemberName: 'ns0:fax' },
            { schemaPath: '/ns0:Root/{choice:1}', selectedMemberIndex: 0, selectedMemberName: 'ns0:email' },
          ],
        },
        TWO_CHOICES,
      );

      const selections = documentDefinition!.choiceSelections!;
      expect(selections).toHaveLength(2);
      expect(selections.map((s) => s.selectedMemberName)).toEqual(['ns0:fax', 'ns0:email']);
      // The unrestored record keeps its own path rather than being replaced by the healed one.
      expect(selections[0].schemaPath).toBe('/ns0:Root/{choice:0}');
    });

    it('reports a conflict instead of letting one type override silently overwrite another', () => {
      const TWINS = `
        <xs:choice>
          <xs:element name="value" type="xs:string"/>
        </xs:choice>
        <xs:choice>
          <xs:element name="value" type="xs:string"/>
        </xs:choice>`;
      const { document, result } = (() => {
        const r = build(
          `<xs:choice><xs:element name="value" type="xs:string"/></xs:choice>`,
          {
            fieldTypeOverrides: [
              {
                schemaPath: '/ns0:Root/{choice:0}/ns0:value',
                type: 'xs:int',
                originalType: 'xs:string',
                variant: FieldOverrideVariant.FORCE,
              },
              {
                schemaPath: '/ns0:Root/{choice:1}/ns0:value',
                type: 'xs:boolean',
                originalType: 'xs:string',
                variant: FieldOverrideVariant.FORCE,
              },
            ],
          },
          TWINS,
        );
        return { document: r.document, result: r };
      })();

      // Both paths now lead to the one surviving `value`. Neither is applied: whichever ran
      // first would otherwise win, so reversing the array would change the field's type.
      const value = document!.fields[0].fields[0].fields[0];
      expect(value.type).toBe(Types.String);
      expect(value.typeOverride).toBe(FieldOverrideVariant.NONE);
      expect(failuresOf(result)).toEqual([
        { kind: 'typeOverride', schemaPath: '/ns0:Root/{choice:0}/ns0:value', reason: 'conflict' },
        { kind: 'typeOverride', schemaPath: '/ns0:Root/{choice:1}/ns0:value', reason: 'conflict' },
      ]);
      expect(relocatedOf(result)).toEqual([]);
      expect(result.documentDefinition!.fieldTypeOverrides!.every((o) => o.unverified)).toBe(true);
    });

    it('does not restore an attribute override onto an element of the same name', () => {
      const WITH_ATTRIBUTE = `
        <xs:choice>
          <xs:element name="id" type="xs:string"/>
        </xs:choice>`;
      const { document, result } = (() => {
        const r = build(
          WITH_ATTRIBUTE,
          {
            fieldTypeOverrides: [
              {
                schemaPath: '/ns0:Root/@id',
                type: 'xs:int',
                originalType: 'xs:string',
                variant: FieldOverrideVariant.FORCE,
              },
            ],
          },
          null,
        );
        return { document: r.document, result: r };
      })();

      const element = document!.fields[0].fields[0].fields.find((f) => f.name === 'id')!;
      expect(element.type).toBe(Types.String);
      expect(failuresOf(result)).toEqual([{ kind: 'typeOverride', schemaPath: '/ns0:Root/@id', reason: 'unresolved' }]);
    });

    it('marks the definition so a save does not stamp a fingerprint over an unrestored override', () => {
      const { documentDefinition } = build(
        `<xs:choice><xs:element name="email" type="xs:string"/></xs:choice>`,
        {
          fieldTypeOverrides: [
            {
              schemaPath: '/ns0:Root/{choice:0}/ns0:gone',
              type: 'xs:int',
              originalType: 'xs:string',
              variant: FieldOverrideVariant.FORCE,
            },
          ],
        },
        null,
      );

      // Without this, the next save would record a fingerprint asserting the stale path was
      // resolved against this schema, and the load after that would trust and apply it unchecked.
      expect(documentDefinition!.fieldTypeOverrides![0].unverified).toBe(true);
    });

    it('tells nested-wrapper branches apart', () => {
      // `sequence(choice(a))` and `sequence(choice(b))` describe alike under any signature that
      // renders a nested wrapper by its kind, or that stops before reaching the difference.
      const NESTED = (inner: string) => `
        <xs:choice>
          <xs:sequence>
            <xs:choice><xs:element name="${inner}" type="xs:string"/></xs:choice>
          </xs:sequence>
        </xs:choice>`;
      const first = build(NESTED('a'), {}).document!.fields[0].fields[0].fields[0];
      const second = build(NESTED('b'), {}).document!.fields[0].fields[0].fields[0];

      expect(SchemaPathService.describeMember(first, { ...namespaceMap })).not.toBe(
        SchemaPathService.describeMember(second, { ...namespaceMap }),
      );
    });

    it('tells wide branches apart when only their last member differs', () => {
      const wide = (last: string) => `
        <xs:choice>
          <xs:sequence>
            <xs:element name="one" type="xs:string"/>
            <xs:element name="two" type="xs:string"/>
            <xs:element name="three" type="xs:string"/>
            <xs:element name="four" type="xs:string"/>
            <xs:element name="five" type="xs:string"/>
            <xs:element name="${last}" type="xs:string"/>
          </xs:sequence>
        </xs:choice>`;
      const first = build(wide('six'), {}).document!.fields[0].fields[0].fields[0];
      const second = build(wide('seven'), {}).document!.fields[0].fields[0].fields[0];

      // A descriptor that named only the leading members would call these the same branch.
      expect(SchemaPathService.describeMember(first, { ...namespaceMap })).not.toBe(
        SchemaPathService.describeMember(second, { ...namespaceMap }),
      );
    });

    it('resolves a type override conflict the same way whichever record comes first', () => {
      const TWINS = `
        <xs:choice><xs:element name="value" type="xs:string"/></xs:choice>
        <xs:choice><xs:element name="value" type="xs:string"/></xs:choice>`;
      const survivor = `<xs:choice><xs:element name="value" type="xs:string"/></xs:choice>`;
      const asInt: IFieldTypeOverride = {
        schemaPath: '/ns0:Root/{choice:0}/ns0:value',
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };
      const asBoolean: IFieldTypeOverride = {
        schemaPath: '/ns0:Root/{choice:1}/ns0:value',
        type: 'xs:boolean',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };

      for (const order of [
        [asInt, asBoolean],
        [asBoolean, asInt],
      ]) {
        const { document } = build(survivor, { fieldTypeOverrides: order }, TWINS);
        // Neither type is applied either way — otherwise array order would decide the outcome.
        expect(document!.fields[0].fields[0].fields[0].type).toBe(Types.String);
      }
    });

    it('keeps cascading heals on distinct paths, so clearing one cannot delete another', () => {
      const THREE = `
        <xs:choice><xs:element name="a" type="xs:string"/></xs:choice>
        <xs:choice><xs:element name="b" type="xs:string"/></xs:choice>`;
      const { documentDefinition } = build(
        `<xs:choice><xs:element name="inserted" type="xs:string"/></xs:choice>` + THREE,
        {
          choiceSelections: [
            { schemaPath: '/ns0:Root/{choice:0}', selectedMemberIndex: 0, selectedMemberName: 'ns0:a' },
            { schemaPath: '/ns0:Root/{choice:1}', selectedMemberIndex: 0, selectedMemberName: 'ns0:b' },
          ],
        },
        THREE,
      );

      // Both shift up by one. `removeChoiceSelection` filters by path, so two records sharing one
      // would be deleted together.
      const paths = documentDefinition!.choiceSelections!.map((sel) => sel.schemaPath);
      expect(paths).toEqual(['/ns0:Root/{choice:1}', '/ns0:Root/{choice:2}']);
      expect(new Set(paths).size).toBe(paths.length);
    });

    it('leaves the neighbours of an unrestored override trusted', () => {
      const body = `<xs:choice><xs:element name="email" type="xs:string"/></xs:choice>`;
      const { documentDefinition } = build(
        body,
        {
          fieldTypeOverrides: [
            {
              schemaPath: '/ns0:Root/{choice:0}/ns0:gone',
              type: 'xs:int',
              originalType: 'xs:string',
              variant: FieldOverrideVariant.FORCE,
            },
            {
              schemaPath: '/ns0:Root/{choice:0}/ns0:email',
              type: 'xs:int',
              originalType: 'xs:string',
              variant: FieldOverrideVariant.FORCE,
            },
          ],
        },
        null,
      );

      // The mark is per entry: one broken override must not cost every other override in the
      // document the trust a fingerprint grants it.
      const stored = documentDefinition!.fieldTypeOverrides!;
      expect(stored.find((o) => o.schemaPath.endsWith('gone'))!.unverified).toBe(true);
      expect(stored.find((o) => o.schemaPath.endsWith('email'))!.unverified).toBeUndefined();
    });

    it('clears the mark when everything restored', () => {
      const body = `<xs:choice><xs:element name="email" type="xs:string"/></xs:choice>`;
      const { documentDefinition } = build(body, {
        fieldTypeOverrides: [
          {
            schemaPath: '/ns0:Root/{choice:0}/ns0:email',
            type: 'xs:int',
            originalType: 'xs:string',
            variant: FieldOverrideVariant.FORCE,
          },
        ],
      });

      expect(documentDefinition!.fieldTypeOverrides![0].unverified).toBeUndefined();
    });
  });
});
