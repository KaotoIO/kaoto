import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  PrimitiveDocument,
  Types,
} from '../../models/datamapper';
import { DocumentTree } from '../../models/datamapper/document-tree';
import { IChoiceSelection, IFieldSubstitution, IFieldTypeOverride } from '../../models/datamapper/metadata';
import { NS_XML_SCHEMA } from '../../models/datamapper/standard-namespaces';
import { FieldOverrideVariant, IFieldSubstituteInfo } from '../../models/datamapper/types';
import { DocumentNodeData } from '../../models/datamapper/visualization';
import {
  getCamelSpringXsd,
  getLazyLoadingTestExtensionsXsd,
  getLazyLoadingTestXsd,
  TestUtil,
} from '../../stubs/datamapper/data-mapper';
import { QName } from '../../xml-schema-ts/QName';
import { SchemaPathService } from '../schema-path.service';
import { TreeParsingService } from '../visualization/tree-parsing.service';
import { VisualizationUtilService } from '../visualization/visualization-util.service';
import { DocumentUtilService } from './document-util.service';
import { XmlSchemaField, XmlSchemaTypeFragment } from './xml-schema/xml-schema-document.model';
import { XmlSchemaDocumentService } from './xml-schema/xml-schema-document.service';
import { XmlSchemaDocumentUtilService } from './xml-schema/xml-schema-document-util.service';
import { XmlSchemaTypesService } from './xml-schema/xml-schema-types.service';

describe('DocumentUtilService', () => {
  const sourceDoc = TestUtil.createSourceOrderDoc();

  describe('getOwnerDocument()', () => {
    it('should return the document owner document', () => {
      let doc = DocumentUtilService.getOwnerDocument(sourceDoc.fields[0].fields[0]);
      expect(doc).toEqual(sourceDoc);
      doc = DocumentUtilService.getOwnerDocument(sourceDoc);
      expect(doc).toEqual(sourceDoc);
    });
  });

  describe('getFieldStack()', () => {
    it('should return field stack', () => {
      const stack = DocumentUtilService.getFieldStack(sourceDoc.fields[0].fields[1]);
      expect(stack).toHaveLength(1);
      expect(stack[0].name).toBe('ShipOrder');
      const stackWithSelf = DocumentUtilService.getFieldStack(sourceDoc.fields[0].fields[1], true);
      expect(stackWithSelf).toHaveLength(2);
      expect(stackWithSelf[0].name).toBe('OrderPerson');
    });

    it('should return empty array for PrimitiveDocument', () => {
      const definition = new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, 'test-doc');
      const primitiveDoc = new PrimitiveDocument(definition);
      const stack = DocumentUtilService.getFieldStack(primitiveDoc);
      expect(stack).toEqual([]);
    });
  });

  describe('resolveTypeFragment()', () => {
    it('should resolve type fragment', () => {
      const testDoc = TestUtil.createSourceOrderDoc();
      const testChildField = new XmlSchemaField(testDoc, 'testField', false);
      testChildField.type = Types.String;
      testDoc.namedTypeFragments['testFragment'] = {
        type: Types.Container,
        minOccurs: 1,
        maxOccurs: 1,
        namedTypeFragmentRefs: [],
        fields: [testChildField],
      };

      const refField = new XmlSchemaField(testDoc.fields[0], 'testRefField', false);
      refField.namedTypeFragmentRefs.push('testFragment');
      testDoc.fields[0].fields.push(refField);
      DocumentUtilService.resolveTypeFragment(refField);

      expect(refField.name).toBe('testRefField');
      expect(refField.type).toEqual(Types.Container);
      expect(refField.minOccurs).toBe(1);
      expect(refField.maxOccurs).toBe(1);
      expect(refField.fields).toHaveLength(1);
      const refChildField = refField.fields[0];
      expect(refChildField.name).toBe('testField');
      expect(refChildField.type).toEqual(Types.String);
    });

    it('should resolve collection type fragment', () => {
      const definition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'camel-spring.xsd': getCamelSpringXsd() },
        { namespaceUri: 'http://camel.apache.org/schema/spring', name: 'routes' },
      );
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      expect(result.validationStatus).toBe('success');
      const document = result.document!;

      const resolvedRoutes = DocumentUtilService.resolveTypeFragment(document.fields[0]);
      const route = resolvedRoutes.fields.find((f) => f.name === 'route');
      // https://github.com/KaotoIO/kaoto/issues/2457
      // occurrences must be taken from the referrer as opposed to the other attributes
      expect(route?.minOccurs).toBe(0);
      expect(route?.maxOccurs).toBe('unbounded');
    });

    it('should not overwrite originalField if already set', () => {
      const testDoc = TestUtil.createSourceOrderDoc();
      const testChildField = new XmlSchemaField(testDoc, 'testField', false);
      testChildField.type = Types.String;
      testDoc.namedTypeFragments['testFragment'] = {
        type: Types.Container,
        minOccurs: 1,
        maxOccurs: 1,
        namedTypeFragmentRefs: [],
        fields: [testChildField],
      };

      const refField = new XmlSchemaField(testDoc.fields[0], 'testRefField', false);
      refField.namedTypeFragmentRefs.push('testFragment');
      testDoc.fields[0].fields.push(refField);

      const existingOriginalField = {
        name: 'testRefField',
        displayName: 'testRefField',
        namespaceURI: '',
        namespacePrefix: null,
        type: Types.String,
        typeQName: null,
        namedTypeFragmentRefs: ['testFragment'],
      };
      refField.originalField = existingOriginalField;

      DocumentUtilService.resolveTypeFragment(refField);

      expect(refField.originalField).toBe(existingOriginalField);
    });

    it('should backfill originalField.fields when originalField was pre-captured without fields and expansion succeeds', () => {
      const testDoc = TestUtil.createSourceOrderDoc();
      const testChildField = new XmlSchemaField(testDoc, 'resolvedChild', false);
      testChildField.type = Types.String;
      testDoc.namedTypeFragments['testFragment'] = {
        type: Types.Container,
        minOccurs: 1,
        maxOccurs: 1,
        namedTypeFragmentRefs: [],
        fields: [testChildField],
      };

      const refField = new XmlSchemaField(testDoc.fields[0], 'testRefField', false);
      refField.namedTypeFragmentRefs.push('testFragment');
      testDoc.fields[0].fields.push(refField);

      refField.originalField = {
        name: 'testRefField',
        displayName: 'testRefField',
        namespaceURI: '',
        namespacePrefix: null,
        type: Types.String,
        typeQName: null,
        namedTypeFragmentRefs: ['testFragment'],
      };

      DocumentUtilService.resolveTypeFragment(refField);

      expect(refField.originalField.fields).toBeDefined();
      expect(refField.originalField.fields).toHaveLength(1);
    });

    it('should not throw and preserve unresolved refs when a namedTypeFragmentRef does not exist in namedTypeFragments', () => {
      const testDoc = TestUtil.createSourceOrderDoc();
      const refField = new XmlSchemaField(testDoc.fields[0], 'missingRefField', false);
      refField.namedTypeFragmentRefs = ['nonExistentRef'];
      testDoc.fields[0].fields.push(refField);

      expect(() => DocumentUtilService.resolveTypeFragment(refField)).not.toThrow();
      expect(refField.namedTypeFragmentRefs).toEqual(['nonExistentRef']);
    });

    // A guard of the generic adoption: XML type fragments never carry refs, the JSON shape is covered in
    // json-schema-document.service.test.ts
    it.each([
      ['the first of them', ['First']],
      ['both of them', ['First', 'Second']],
    ])('should adopt each of two fragments that refer to each other once when a field refers to %s', (_desc, refs) => {
      const testDoc = TestUtil.createSourceOrderDoc();
      testDoc.namedTypeFragments['First'] = {
        fields: [new XmlSchemaField(testDoc, 'firstChild', false)],
        namedTypeFragmentRefs: ['Second'],
      };
      testDoc.namedTypeFragments['Second'] = {
        fields: [new XmlSchemaField(testDoc, 'secondChild', false)],
        namedTypeFragmentRefs: ['First'],
      };
      const refField = new XmlSchemaField(testDoc.fields[0], 'cyclicRefField', false);
      refField.namedTypeFragmentRefs = [...refs];
      testDoc.fields[0].fields.push(refField);

      DocumentUtilService.resolveTypeFragment(refField);

      expect(refField.fields.map((f) => f.name)).toEqual(['firstChild', 'secondChild']);
      expect(refField.namedTypeFragmentRefs).toEqual([]);
    });
  });

  describe('adoptTypeFragment()', () => {
    it('should adopt type when fragment has type defined', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = new XmlSchemaField(doc, 'testField', false);
      field.type = Types.AnyType;

      const fragment = {
        type: Types.String,
        fields: [],
        namedTypeFragmentRefs: [],
      };

      DocumentUtilService.adoptTypeFragment(field, fragment);

      expect(field.type).toBe(Types.String);
    });

    it('should adopt minOccurs when fragment has it defined', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = new XmlSchemaField(doc, 'testField', false);
      field.type = Types.String;

      const fragment = {
        minOccurs: 5,
        fields: [],
        namedTypeFragmentRefs: [],
      };

      DocumentUtilService.adoptTypeFragment(field, fragment);

      expect(field.minOccurs).toBe(5);
    });

    it('should adopt maxOccurs when fragment has it defined', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = new XmlSchemaField(doc, 'testField', false);
      field.type = Types.String;

      const fragment = {
        maxOccurs: 10,
        fields: [],
        namedTypeFragmentRefs: [],
      };

      DocumentUtilService.adoptTypeFragment(field, fragment);

      expect(field.maxOccurs).toBe(10);
    });

    it('should adopt all fields from fragment', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = new XmlSchemaField(doc, 'testField', false);
      field.type = Types.Container;

      const fragmentField1 = new XmlSchemaField(doc, 'child1', false);
      fragmentField1.type = Types.String;
      const fragmentField2 = new XmlSchemaField(doc, 'child2', false);
      fragmentField2.type = Types.Integer;

      const fragment = {
        fields: [fragmentField1, fragmentField2],
        namedTypeFragmentRefs: [],
      };

      DocumentUtilService.adoptTypeFragment(field, fragment);

      expect(field.fields).toHaveLength(2);
    });

    it('should not throw when a namedTypeFragmentRef inside a fragment does not exist in namedTypeFragments', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = new XmlSchemaField(doc, 'testField', false);

      const fragment = {
        fields: [],
        namedTypeFragmentRefs: ['nonExistentChildRef'],
      };

      expect(() => DocumentUtilService.adoptTypeFragment(field, fragment)).not.toThrow();
      expect(field.fields).toHaveLength(0);
    });
  });

  describe('collectTypeFragments()', () => {
    it('should return empty lists for a field without refs', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = new XmlSchemaField(doc, 'testField', false);

      const result = DocumentUtilService.collectTypeFragments(field);

      expect(result.fragments).toEqual([]);
      expect(result.unresolvedRefs).toEqual([]);
    });

    it('should collect nested fragments in adoption order without changing the field, the document or the fragments', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const outerChild = new XmlSchemaField(doc, 'outerChild', false);
      const innerChild = new XmlSchemaField(doc, 'innerChild', false);
      const outer: XmlSchemaTypeFragment = { fields: [outerChild], namedTypeFragmentRefs: ['Inner'] };
      const inner: XmlSchemaTypeFragment = { fields: [innerChild], namedTypeFragmentRefs: [] };
      doc.namedTypeFragments['Outer'] = outer;
      doc.namedTypeFragments['Inner'] = inner;
      const field = new XmlSchemaField(doc, 'testField', false);
      field.namedTypeFragmentRefs = ['Outer'];
      const totalFieldCount = doc.totalFieldCount;
      const fragmentKeys = Object.keys(doc.namedTypeFragments);

      const result = DocumentUtilService.collectTypeFragments(field);

      expect(result.fragments).toHaveLength(2);
      expect(result.fragments[0]).toBe(outer);
      expect(result.fragments[1]).toBe(inner);
      expect(result.unresolvedRefs).toEqual([]);
      expect(field.fields).toHaveLength(0);
      expect(field.namedTypeFragmentRefs).toEqual(['Outer']);
      expect(field.originalField).toBeUndefined();
      expect(doc.totalFieldCount).toBe(totalFieldCount);
      expect(Object.keys(doc.namedTypeFragments)).toEqual(fragmentKeys);
      expect(outer.fields).toHaveLength(1);
      expect(outer.fields[0]).toBe(outerChild);
      expect(outer.namedTypeFragmentRefs).toEqual(['Inner']);
      expect(inner.fields).toHaveLength(1);
      expect(inner.fields[0]).toBe(innerChild);
      expect(inner.namedTypeFragmentRefs).toEqual([]);
    });

    it('should list missing refs at the top level and nested, and still return the fragments that exist', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const outer: XmlSchemaTypeFragment = { fields: [], namedTypeFragmentRefs: ['MissingNested'] };
      doc.namedTypeFragments['Outer'] = outer;
      const field = new XmlSchemaField(doc, 'testField', false);
      field.namedTypeFragmentRefs = ['MissingTop', 'Outer'];

      const result = DocumentUtilService.collectTypeFragments(field);

      expect(result.fragments).toHaveLength(1);
      expect(result.fragments[0]).toBe(outer);
      expect(result.unresolvedRefs).toEqual(['MissingTop', 'MissingNested']);
    });

    it('should return a fragment that refers to itself once', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const self: XmlSchemaTypeFragment = { fields: [], namedTypeFragmentRefs: ['Self'] };
      doc.namedTypeFragments['Self'] = self;
      const field = new XmlSchemaField(doc, 'testField', false);
      field.namedTypeFragmentRefs = ['Self'];

      const result = DocumentUtilService.collectTypeFragments(field);

      expect(result.fragments).toHaveLength(1);
      expect(result.fragments[0]).toBe(self);
      expect(result.unresolvedRefs).toEqual([]);
    });

    it('should return each of two fragments that refer to each other once', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const first: XmlSchemaTypeFragment = { fields: [], namedTypeFragmentRefs: ['Second'] };
      const second: XmlSchemaTypeFragment = { fields: [], namedTypeFragmentRefs: ['First'] };
      doc.namedTypeFragments['First'] = first;
      doc.namedTypeFragments['Second'] = second;
      const field = new XmlSchemaField(doc, 'testField', false);
      field.namedTypeFragmentRefs = ['First'];

      const result = DocumentUtilService.collectTypeFragments(field);

      expect(result.fragments).toHaveLength(2);
      expect(result.fragments[0]).toBe(first);
      expect(result.fragments[1]).toBe(second);
      expect(result.unresolvedRefs).toEqual([]);
    });

    it('should return a fragment reached through two refs once', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shared: XmlSchemaTypeFragment = { fields: [], namedTypeFragmentRefs: [] };
      const left: XmlSchemaTypeFragment = { fields: [], namedTypeFragmentRefs: ['Shared'] };
      const right: XmlSchemaTypeFragment = { fields: [], namedTypeFragmentRefs: ['Shared'] };
      doc.namedTypeFragments['Shared'] = shared;
      doc.namedTypeFragments['Left'] = left;
      doc.namedTypeFragments['Right'] = right;
      const field = new XmlSchemaField(doc, 'testField', false);
      field.namedTypeFragmentRefs = ['Left', 'Right'];

      const result = DocumentUtilService.collectTypeFragments(field);

      expect(result.fragments).toHaveLength(3);
      expect(result.fragments[0]).toBe(left);
      expect(result.fragments[1]).toBe(shared);
      expect(result.fragments[2]).toBe(right);
      expect(result.unresolvedRefs).toEqual([]);
    });
  });

  describe('processTypeOverrides()', () => {
    it('should not modify document when no overrides provided', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson');

      DocumentUtilService.processTypeOverrides(doc, [], {}, XmlSchemaTypesService.parseTypeOverride);

      expect(orderPerson?.type).toBe(Types.String);
      expect(orderPerson?.typeOverride).toBe(FieldOverrideVariant.NONE);
    });

    it('should apply type override to top-level field', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson');
      expect(orderPerson?.type).toBe(Types.Integer);
      expect(orderPerson?.typeOverride).toBe(FieldOverrideVariant.FORCE);
    });

    it('should apply type override to nested field', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/ShipTo/City',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const shipTo = doc.fields[0].fields.find((f) => f.name === 'ShipTo');
      const city = shipTo?.fields.find((f) => f.name === 'City');
      expect(city?.type).toBe(Types.Integer);
      expect(city?.typeOverride).toBe(FieldOverrideVariant.FORCE);
      expect(city?.fields).toEqual([]);
    });

    it('should apply multiple type overrides', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
        {
          schemaPath: '/ns0:ShipOrder/ShipTo/City',
          type: 'xs:boolean',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson');
      expect(orderPerson?.type).toBe(Types.Integer);

      const shipTo = doc.fields[0].fields.find((f) => f.name === 'ShipTo');
      const city = shipTo?.fields.find((f) => f.name === 'City');
      expect(city?.type).toBe(Types.Boolean);
    });

    it('should set namedTypeFragmentRefs for Container type override', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
          type: 'ns0:CustomType',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.SAFE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson');
      expect(orderPerson?.type).toBe(Types.Container);
      expect(orderPerson?.namedTypeFragmentRefs).toHaveLength(1);
      expect(orderPerson?.fields).toEqual([]);
    });

    it('should not resolve type fragments for fields without overrides', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'lazy.xsd': getLazyLoadingTestXsd() },
      );
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      expect(result.validationStatus).toBe('success');
      const doc = result.document!;
      const namespaceMap = { tns: 'http://www.example.com/LAZYTEST', xs: NS_XML_SCHEMA };

      const personBeforeOverride = doc.fields[0].fields.find((f) => f.name === 'Person');
      const companyBeforeOverride = doc.fields[0].fields.find((f) => f.name === 'Company');
      expect(personBeforeOverride?.namedTypeFragmentRefs).toHaveLength(1);
      expect(personBeforeOverride?.fields).toHaveLength(0);
      expect(companyBeforeOverride?.namedTypeFragmentRefs).toHaveLength(1);
      expect(companyBeforeOverride?.fields).toHaveLength(0);

      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/tns:Root/tns:Person/tns:Name',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const companyAfterOverride = doc.fields[0].fields.find((f) => f.name === 'Company');
      expect(companyAfterOverride?.namedTypeFragmentRefs).toHaveLength(1);
      expect(companyAfterOverride?.fields).toHaveLength(0);
    });

    it('should only resolve fragments along the path to override', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'lazy.xsd': getLazyLoadingTestXsd() },
      );
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      expect(result.validationStatus).toBe('success');
      const doc = result.document!;
      const namespaceMap = { tns: 'http://www.example.com/LAZYTEST', xs: NS_XML_SCHEMA };

      const personBeforeOverride = doc.fields[0].fields.find((f) => f.name === 'Person');
      expect(personBeforeOverride?.namedTypeFragmentRefs).toHaveLength(1);
      expect(personBeforeOverride?.fields).toHaveLength(0);

      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/tns:Root/tns:Person/tns:Address/tns:City',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const personAfterOverride = doc.fields[0].fields.find((f) => f.name === 'Person');
      expect(personAfterOverride?.namedTypeFragmentRefs).toHaveLength(0);

      const contactField = personAfterOverride?.fields.find((f) => f.name === 'Contact');
      expect(contactField?.namedTypeFragmentRefs).toHaveLength(1);
      expect(contactField?.fields).toHaveLength(0);
    });

    it('should apply type override to a field nested inside a choice member using schema path', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      const emailField = new XmlSchemaField(choiceField, 'email', false);
      const emailAddressField = new XmlSchemaField(emailField, 'emailAddress', false);
      emailAddressField.type = Types.String;
      emailField.fields = [emailAddressField];
      choiceField.fields = [emailField];
      shipOrderField.fields.push(choiceField);

      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/{choice:0}/email/emailAddress',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      expect(emailAddressField.type).toBe(Types.Integer);
    });

    it('should apply type override to a field through nested choice compositors using schema path', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const shipOrderField = doc.fields[0];
      const outerChoice = new XmlSchemaField(shipOrderField, 'choice', false);
      outerChoice.wrapperKind = 'choice';
      const innerChoice = new XmlSchemaField(outerChoice, 'choice', false);
      innerChoice.wrapperKind = 'choice';
      const targetField = new XmlSchemaField(innerChoice, 'targetField', false);
      targetField.type = Types.String;
      innerChoice.fields = [targetField];
      outerChoice.fields = [innerChoice];
      shipOrderField.fields.push(outerChoice);

      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/{choice:0}/{choice:0}/targetField',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      expect(targetField.type).toBe(Types.Integer);
    });

    it('should handle multiple overrides in different branches efficiently', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'lazy.xsd': getLazyLoadingTestXsd() },
      );
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      expect(result.validationStatus).toBe('success');
      const doc = result.document!;
      const namespaceMap = { tns: 'http://www.example.com/LAZYTEST', xs: NS_XML_SCHEMA };

      const personBeforeOverride = doc.fields[0].fields.find((f) => f.name === 'Person');
      const companyBeforeOverride = doc.fields[0].fields.find((f) => f.name === 'Company');
      expect(personBeforeOverride?.namedTypeFragmentRefs).toHaveLength(1);
      expect(personBeforeOverride?.fields).toHaveLength(0);
      expect(companyBeforeOverride?.namedTypeFragmentRefs).toHaveLength(1);
      expect(companyBeforeOverride?.fields).toHaveLength(0);

      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/tns:Root/tns:Person/tns:Name',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
        {
          schemaPath: '/tns:Root/tns:Company/tns:CompanyName',
          type: 'xs:boolean',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const personAfterOverride = doc.fields[0].fields.find((f) => f.name === 'Person');
      const nameField = personAfterOverride?.fields.find((f) => f.name === 'Name');
      expect(nameField?.type).toBe(Types.Integer);

      const companyAfterOverride = doc.fields[0].fields.find((f) => f.name === 'Company');
      const companyNameField = companyAfterOverride?.fields.find((f) => f.name === 'CompanyName');
      expect(companyNameField?.type).toBe(Types.Boolean);

      const personAddressField = personAfterOverride?.fields.find((f) => f.name === 'Address');
      const personContactField = personAfterOverride?.fields.find((f) => f.name === 'Contact');
      expect(personAddressField?.namedTypeFragmentRefs).toHaveLength(1);
      expect(personAddressField?.fields).toHaveLength(0);
      expect(personContactField?.namedTypeFragmentRefs).toHaveLength(1);
      expect(personContactField?.fields).toHaveLength(0);

      const companyAddressField = companyAfterOverride?.fields.find((f) => f.name === 'HeadOffice');
      const companyContactField = companyAfterOverride?.fields.find((f) => f.name === 'CompanyContact');
      expect(companyAddressField?.namedTypeFragmentRefs).toHaveLength(1);
      expect(companyAddressField?.fields).toHaveLength(0);
      expect(companyContactField?.namedTypeFragmentRefs).toHaveLength(1);
      expect(companyContactField?.fields).toHaveLength(0);
    });
  });

  describe('processTypeOverride()', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };

    it('should apply override to field and add it to document definition', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };

      const result = DocumentUtilService.processTypeOverride(
        doc,
        override,
        namespaceMap,
        XmlSchemaTypesService.parseTypeOverride,
      );

      expect(result).toBe(true);
      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson');
      expect(orderPerson?.type).toBe(Types.Integer);
      expect(doc.definition.fieldTypeOverrides).toHaveLength(1);
      expect(doc.definition.fieldTypeOverrides![0]).toEqual(override);
    });

    it('should return false when field is not found', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ns0:NonExistent',
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };

      const result = DocumentUtilService.processTypeOverride(
        doc,
        override,
        namespaceMap,
        XmlSchemaTypesService.parseTypeOverride,
      );

      expect(result).toBe(false);
      expect(doc.definition.fieldTypeOverrides).toBeUndefined();
    });

    it('should update an existing override with the same schemaPath', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const first: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, first, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const second: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        type: 'xs:boolean',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, second, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      expect(doc.definition.fieldTypeOverrides).toHaveLength(1);
      expect(doc.definition.fieldTypeOverrides![0].type).toBe('xs:boolean');
    });
  });

  describe('removeTypeOverride()', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };

    it('should restore the original field type, remove override from definition, and return true', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, override, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const result = DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/ns0:OrderPerson', namespaceMap);

      expect(result).toBe(true);
      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson');
      expect(orderPerson?.typeOverride).toBe(FieldOverrideVariant.NONE);
      expect(doc.definition.fieldTypeOverrides).toHaveLength(0);
    });

    it('should return false when override does not exist for the given path', () => {
      const doc = TestUtil.createSourceOrderDoc();

      const result = DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/ns0:OrderPerson', namespaceMap);

      expect(result).toBe(false);
    });

    it('should return false when fieldTypeOverrides is undefined', () => {
      const doc = TestUtil.createSourceOrderDoc();
      delete doc.definition.fieldTypeOverrides;

      const result = DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/ns0:OrderPerson', namespaceMap);

      expect(result).toBe(false);
    });

    it('should return false when schemaPath is not present in fieldTypeOverrides', () => {
      const doc = TestUtil.createSourceOrderDoc();
      doc.definition.fieldTypeOverrides = [
        {
          schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      const result = DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/NonExistent', namespaceMap);

      expect(result).toBe(false);
    });

    it('should restore fields=[] and refs=[] when reverting override on a simple-type field', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, override, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      expect(orderPerson.originalField?.fields).toBeUndefined();
      expect(orderPerson.originalField?.namedTypeFragmentRefs).toHaveLength(0);

      DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/ns0:OrderPerson', namespaceMap);

      expect(orderPerson.fields).toHaveLength(0);
      expect(orderPerson.namedTypeFragmentRefs).toHaveLength(0);
      expect(orderPerson.originalField).toBeUndefined();
    });

    it('should restore namedTypeFragmentRefs when reverting override on a named-type field that was not yet expanded', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'lazy.xsd': getLazyLoadingTestXsd() },
      );
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      expect(result.validationStatus).toBe('success');
      const doc = result.document!;
      const lazyNamespaceMap = { tns: 'http://www.example.com/LAZYTEST', xs: NS_XML_SCHEMA };

      const person = doc.fields[0].fields.find((f) => f.name === 'Person')!;
      expect(person.namedTypeFragmentRefs).toHaveLength(1);
      expect(person.fields).toHaveLength(0);

      const override: IFieldTypeOverride = {
        schemaPath: '/tns:Root/tns:Person',
        type: 'xs:string',
        originalType: 'tns:PersonType',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, override, lazyNamespaceMap, XmlSchemaTypesService.parseTypeOverride);

      expect(person.originalField?.fields).toBeUndefined();
      expect(person.originalField?.namedTypeFragmentRefs).toHaveLength(1);
      expect(person.fields).toHaveLength(0);
      expect(person.namedTypeFragmentRefs).toHaveLength(0);

      DocumentUtilService.removeTypeOverride(doc, '/tns:Root/tns:Person', lazyNamespaceMap);

      expect(person.namedTypeFragmentRefs).toHaveLength(1);
      expect(person.fields).toHaveLength(0);
      expect(person.originalField).toBeUndefined();
    });

    it('should restore inline children when reverting override on an XML anonymous-type field', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipTo = doc.fields[0].fields.find((f) => f.name === 'ShipTo')!;
      const originalChildren = shipTo.fields;
      expect(originalChildren).toHaveLength(4);
      expect(shipTo.namedTypeFragmentRefs).toHaveLength(0);

      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ShipTo',
        type: 'xs:string',
        originalType: 'container',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, override, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      expect(shipTo.fields).toHaveLength(0);
      expect(shipTo.originalField?.fields).toEqual(originalChildren);
      expect(shipTo.originalField?.namedTypeFragmentRefs).toHaveLength(0);

      DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/ShipTo', namespaceMap);

      expect(shipTo.fields).toEqual(originalChildren);
      expect(shipTo.fields.map((f) => f.name)).toEqual(['Name', 'Address', 'City', 'Country']);
      expect(shipTo.namedTypeFragmentRefs).toHaveLength(0);
      expect(shipTo.originalField).toBeUndefined();
    });

    it('should preserve namespace values across apply and revert of a type override', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap2 = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      const originalNamespaceURI = orderPerson.namespaceURI;
      const originalNamespacePrefix = orderPerson.namespacePrefix;

      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        type: 'xs:int',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, override, namespaceMap2, XmlSchemaTypesService.parseTypeOverride);

      expect(orderPerson.originalField!.namespaceURI).toBe(originalNamespaceURI);
      expect(orderPerson.originalField!.namespacePrefix).toBe(originalNamespacePrefix);

      DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/ns0:OrderPerson', namespaceMap2);

      expect(orderPerson.namespaceURI).toBe(originalNamespaceURI);
      expect(orderPerson.namespacePrefix).toBe(originalNamespacePrefix);
    });

    it('should capture and restore null namespace values without coercing to empty string', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap2 = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const shipTo = doc.fields[0].fields.find((f) => f.name === 'ShipTo')!;
      shipTo.namespaceURI = '';
      shipTo.namespacePrefix = null;

      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ShipTo',
        type: 'xs:string',
        originalType: 'container',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, override, namespaceMap2, XmlSchemaTypesService.parseTypeOverride);

      expect(shipTo.originalField!.namespaceURI).toBe('');
      expect(shipTo.originalField!.namespacePrefix).toBeNull();

      DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/ShipTo', namespaceMap2);

      expect(shipTo.namespaceURI).toBe('');
      expect(shipTo.namespacePrefix).toBeNull();
    });

    it('should restore both inline children and refs when reverting override on a field with both set', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];

      const mixedField = new XmlSchemaField(shipOrderField, 'mixedField', false);
      mixedField.type = Types.Container;
      mixedField.namedTypeFragmentRefs = ['someRef'];
      const childField = new XmlSchemaField(mixedField, 'child', false);
      childField.type = Types.String;
      mixedField.fields.push(childField);
      shipOrderField.fields.push(mixedField);

      const originalChildren = mixedField.fields;
      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/mixedField',
        type: 'xs:string',
        originalType: 'container',
        variant: FieldOverrideVariant.FORCE,
      };
      DocumentUtilService.processTypeOverride(doc, override, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      expect(mixedField.fields).toHaveLength(0);
      expect(mixedField.namedTypeFragmentRefs).toHaveLength(0);
      expect(mixedField.originalField?.fields).toEqual(originalChildren);
      expect(mixedField.originalField?.namedTypeFragmentRefs).toEqual(['someRef']);

      DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/mixedField', namespaceMap);

      expect(mixedField.fields).toEqual(originalChildren);
      expect(mixedField.namedTypeFragmentRefs).toEqual(['someRef']);
      expect(mixedField.originalField).toBeUndefined();
    });

    it('should clear isAbstractType on type override and restore on revert', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      field.isAbstractType = true;

      const override: IFieldTypeOverride = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        type: 'ns0:CustomType',
        originalType: 'xs:string',
        variant: FieldOverrideVariant.SAFE,
      };
      DocumentUtilService.processTypeOverride(doc, override, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      expect(field.isAbstractType).toBeUndefined();
      expect(field.originalField?.isAbstractType).toBe(true);

      DocumentUtilService.removeTypeOverride(doc, '/ns0:ShipOrder/ns0:OrderPerson', namespaceMap);

      expect(field.isAbstractType).toBe(true);
      expect(field.originalField).toBeUndefined();
    });
  });

  describe('processOverrides()', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };

    it('reports the overrides of a kind it was given no function for, on a field that exists', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const schemaPath = '/ns0:ShipOrder/ns0:OrderPerson';
      const fieldTypeOverrides: IFieldTypeOverride[] = [
        { schemaPath, type: 'xs:int', originalType: 'xs:string', variant: FieldOverrideVariant.FORCE },
      ];
      const fieldSubstitutions: IFieldSubstitution[] = [{ schemaPath, name: 'ns0:Cat', originalName: 'ns0:Animal' }];

      const report = DocumentUtilService.processOverrides(
        doc,
        { fieldTypeOverrides, fieldSubstitutions },
        namespaceMap,
        {},
      );

      expect(report.failures.map(({ kind, reason }) => ({ kind, reason }))).toEqual([
        { kind: 'substitution', reason: 'unknownSubstitute' },
        { kind: 'typeOverride', reason: 'unreadableType' },
      ]);
      expect(SchemaPathService.navigateToField(doc, schemaPath, namespaceMap)?.type).toBe(Types.String);
    });

    it('should apply type overrides and choice selections in depth order', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      const memberEmail = new XmlSchemaField(choiceField, 'email', false);
      const emailAddressField = new XmlSchemaField(memberEmail, 'emailAddress', false);
      emailAddressField.type = Types.String;
      memberEmail.fields = [emailAddressField];
      const memberPhone = new XmlSchemaField(choiceField, 'phone', false);
      choiceField.fields = [memberEmail, memberPhone];
      shipOrderField.fields.push(choiceField);

      const typeOverrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/{choice:0}/email/emailAddress',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];
      const choiceSelections: IChoiceSelection[] = [
        { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 0 },
      ];

      DocumentUtilService.processOverrides(doc, { fieldTypeOverrides: typeOverrides, choiceSelections }, namespaceMap, {
        parseTypeOverride: XmlSchemaTypesService.parseTypeOverride,
        resolveSubstituteFn: () => undefined,
      });

      expect(choiceField.selectedMemberIndex).toBe(0);
      expect(emailAddressField.type).toBe(Types.Integer);
    });

    it('should apply type overrides before choice selections at same depth', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap2 = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      choiceField.fields = [
        new XmlSchemaField(choiceField, 'optA', false),
        new XmlSchemaField(choiceField, 'optB', false),
      ];
      shipOrderField.fields.push(choiceField);

      const typeOverrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];
      const choiceSelections: IChoiceSelection[] = [
        { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 1 },
      ];

      // Observed at the resolution seam every kind goes through, so the assertion is about the
      // order the overrides are processed in rather than which helper happens to carry them.
      const resolveSpy = vi.spyOn(SchemaPathService, 'resolveField');

      try {
        DocumentUtilService.processOverrides(
          doc,
          { fieldTypeOverrides: typeOverrides, choiceSelections },
          namespaceMap2,
          { parseTypeOverride: XmlSchemaTypesService.parseTypeOverride, resolveSubstituteFn: () => undefined },
        );

        const resolvedPaths = resolveSpy.mock.calls.map(([, schemaPath]) => schemaPath);
        expect(resolvedPaths.indexOf('/ns0:ShipOrder/ns0:OrderPerson')).toBeGreaterThanOrEqual(0);
        expect(resolvedPaths.indexOf('/ns0:ShipOrder/ns0:OrderPerson')).toBeLessThan(
          resolvedPaths.indexOf('/ns0:ShipOrder/{choice:0}'),
        );
      } finally {
        resolveSpy.mockRestore();
      }
    });

    it('should handle empty arrays without errors', () => {
      const doc = TestUtil.createSourceOrderDoc();

      expect(() => {
        DocumentUtilService.processOverrides(doc, {}, namespaceMap, {
          parseTypeOverride: XmlSchemaTypesService.parseTypeOverride,
          resolveSubstituteFn: () => undefined,
        });
      }).not.toThrow();
    });
  });

  describe('discardUnrestoredOverrides() and reconcileWithSavedDefinition()', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };

    const KEPT: IFieldTypeOverride = {
      schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
      type: 'xs:int',
      originalType: 'xs:string',
      variant: FieldOverrideVariant.FORCE,
    };
    const GONE: IFieldTypeOverride = { ...KEPT, schemaPath: '/ns0:ShipOrder/ns0:Gone' };
    const GONE_SELECTION: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/{choice:9}', selectedMemberIndex: 0 };
    const GONE_SUBSTITUTION: IFieldSubstitution = {
      schemaPath: '/ns0:ShipOrder/ns0:Gone',
      name: 'ns0:Cat',
      originalName: 'ns0:AbstractAnimal',
    };

    /** A document whose definition holds the given entries, restored as the load path would. */
    const restore = (definition: Partial<DocumentDefinition>) => {
      const doc = TestUtil.createSourceOrderDoc();
      Object.assign(doc.definition, definition);
      const report = DocumentUtilService.processOverrides(doc, doc.definition, namespaceMap, {
        parseTypeOverride: XmlSchemaTypesService.parseTypeOverride,
        resolveSubstituteFn: () => undefined,
      });
      return { doc, report };
    };

    it('reports which document the failures belong to', () => {
      const { doc, report } = restore({ fieldTypeOverrides: [GONE] });

      expect(report.documentType).toBe(doc.documentType);
      expect(report.documentId).toBe(doc.documentId);
    });

    it('removes the unrestored entries of every kind and keeps the restored ones', () => {
      const { doc, report } = restore({
        fieldTypeOverrides: [KEPT, GONE],
        choiceSelections: [GONE_SELECTION],
        fieldSubstitutions: [GONE_SUBSTITUTION],
      });
      expect(report.failures.map((failure) => failure.kind).sort()).toEqual([
        'choiceSelection',
        'substitution',
        'typeOverride',
      ]);

      DocumentUtilService.discardUnrestoredOverrides(doc, report.failures);

      expect(doc.definition.fieldTypeOverrides).toEqual([KEPT]);
      expect(doc.definition.choiceSelections).toEqual([]);
      expect(doc.definition.fieldSubstitutions).toEqual([]);
    });

    it('leaves a kind the definition has no list for without one', () => {
      const { doc, report } = restore({ fieldTypeOverrides: undefined, choiceSelections: [GONE_SELECTION] });

      DocumentUtilService.discardUnrestoredOverrides(doc, report.failures);

      expect(doc.definition.fieldTypeOverrides).toBeUndefined();
      expect(doc.definition.choiceSelections).toEqual([]);
    });

    it('keeps a setting reapplied on the same path since the report was made', () => {
      const { doc, report } = restore({ fieldTypeOverrides: [{ ...KEPT, type: 'nope:Missing' }] });
      // The user picks a readable type for the same field: the entry at that path is replaced.
      doc.definition.fieldTypeOverrides = [KEPT];

      DocumentUtilService.discardUnrestoredOverrides(doc, report.failures);

      expect(doc.definition.fieldTypeOverrides).toEqual([KEPT]);
    });

    it('keeps an equal setting reapplied since the report was made, which may now restore', () => {
      // The same type reapplied once its namespace prefix is known: equal content, a new entry.
      const { doc, report } = restore({ fieldTypeOverrides: [GONE] });
      const reapplied = { ...GONE };
      doc.definition.fieldTypeOverrides = [reapplied];

      expect(
        DocumentUtilService.reconcileWithSavedDefinition([report], doc.documentType, doc.documentId, doc.definition),
      ).toEqual([]);

      DocumentUtilService.discardUnrestoredOverrides(doc, report.failures);
      expect(doc.definition.fieldTypeOverrides).toHaveLength(1);
      expect(doc.definition.fieldTypeOverrides[0]).toBe(reapplied);
    });

    it('drops the report of a document that no longer has saved settings', () => {
      const { doc, report } = restore({ fieldTypeOverrides: [GONE] });

      expect(DocumentUtilService.reconcileWithSavedDefinition([report], doc.documentType, doc.documentId, {})).toEqual(
        [],
      );
    });

    it('narrows a report to the entries the definition still holds, and drops it once none are left', () => {
      const { doc, report } = restore({ fieldTypeOverrides: [GONE], choiceSelections: [GONE_SELECTION] });
      const other = { ...report, documentType: DocumentType.TARGET_BODY };
      const { documentType, documentId } = doc;

      doc.definition.choiceSelections = [];
      const narrowed = DocumentUtilService.reconcileWithSavedDefinition(
        [report, other],
        documentType,
        documentId,
        doc.definition,
      );
      expect(narrowed[0].failures.map((failure) => failure.kind)).toEqual(['typeOverride']);
      expect(narrowed[1]).toBe(other);

      doc.definition.fieldTypeOverrides = [];
      expect(
        DocumentUtilService.reconcileWithSavedDefinition(narrowed, documentType, documentId, doc.definition),
      ).toEqual([other]);
    });

    it('returns an unchanged report as is', () => {
      const { doc, report } = restore({ fieldTypeOverrides: [GONE] });

      const [kept] = DocumentUtilService.reconcileWithSavedDefinition(
        [report],
        doc.documentType,
        doc.documentId,
        doc.definition,
      );

      expect(kept).toBe(report);
    });
  });

  describe('invalidateDescendants()', () => {
    it('should remove type overrides that are descendants of the given path', () => {
      const doc = TestUtil.createSourceOrderDoc();
      doc.definition.fieldTypeOverrides = [
        {
          schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
        {
          schemaPath: '/ns0:ShipOrder/ShipTo/City',
          type: 'xs:boolean',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.invalidateDescendants(doc, '/ns0:ShipOrder/ShipTo');

      expect(doc.definition.fieldTypeOverrides).toHaveLength(1);
      expect(doc.definition.fieldTypeOverrides[0].schemaPath).toBe('/ns0:ShipOrder/ns0:OrderPerson');
    });

    it('should remove choice selections that are descendants of the given path', () => {
      const doc = TestUtil.createSourceOrderDoc();
      doc.definition.choiceSelections = [
        { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 0 },
        { schemaPath: '/ns0:ShipOrder/{choice:0}/email/{choice:0}', selectedMemberIndex: 1 },
      ];

      DocumentUtilService.invalidateDescendants(doc, '/ns0:ShipOrder/{choice:0}/email');

      expect(doc.definition.choiceSelections).toHaveLength(1);
      expect(doc.definition.choiceSelections[0].schemaPath).toBe('/ns0:ShipOrder/{choice:0}');
    });

    it('should preserve the entry at the exact schemaPath', () => {
      const doc = TestUtil.createSourceOrderDoc();
      doc.definition.fieldTypeOverrides = [
        {
          schemaPath: '/ns0:ShipOrder/ShipTo',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
        {
          schemaPath: '/ns0:ShipOrder/ShipTo/City',
          type: 'xs:boolean',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.FORCE,
        },
      ];

      DocumentUtilService.invalidateDescendants(doc, '/ns0:ShipOrder/ShipTo');

      expect(doc.definition.fieldTypeOverrides).toHaveLength(1);
      expect(doc.definition.fieldTypeOverrides[0].schemaPath).toBe('/ns0:ShipOrder/ShipTo');
    });

    it('should handle undefined fieldTypeOverrides and choiceSelections without errors', () => {
      const doc = TestUtil.createSourceOrderDoc();
      delete doc.definition.fieldTypeOverrides;
      delete doc.definition.choiceSelections;

      expect(() => {
        DocumentUtilService.invalidateDescendants(doc, '/ns0:ShipOrder');
      }).not.toThrow();
    });
  });

  describe('processChoiceSelections()', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

    function addChoiceFieldToShipOrder(doc: ReturnType<typeof TestUtil.createSourceOrderDoc>) {
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      const memberEmail = new XmlSchemaField(choiceField, 'email', false);
      const memberPhone = new XmlSchemaField(choiceField, 'phone', false);
      choiceField.fields = [memberEmail, memberPhone];
      shipOrderField.fields.push(choiceField);
      return choiceField;
    }

    it('should do nothing when selections array is empty', () => {
      const doc = TestUtil.createSourceOrderDoc();
      addChoiceFieldToShipOrder(doc);

      DocumentUtilService.processChoiceSelections(doc, [], namespaceMap);

      expect(doc.definition.choiceSelections).toBeUndefined();
    });

    it('should apply multiple choice selections', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choice0 = new XmlSchemaField(shipOrderField, 'choice', false);
      choice0.wrapperKind = 'choice';
      choice0.fields = [new XmlSchemaField(choice0, 'email', false), new XmlSchemaField(choice0, 'phone', false)];
      const choice1 = new XmlSchemaField(shipOrderField, 'choice', false);
      choice1.wrapperKind = 'choice';
      choice1.fields = [new XmlSchemaField(choice1, 'fax', false), new XmlSchemaField(choice1, 'mobile', false)];
      shipOrderField.fields.push(choice0, choice1);

      const selections: IChoiceSelection[] = [
        { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 0 },
        { schemaPath: '/ns0:ShipOrder/{choice:1}', selectedMemberIndex: 1 },
      ];

      DocumentUtilService.processChoiceSelections(doc, selections, namespaceMap);

      expect(choice0.selectedMemberIndex).toBe(0);
      expect(choice1.selectedMemberIndex).toBe(1);
    });
  });

  describe('processChoiceSelection()', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

    function makeChoiceField(parent: XmlSchemaField, memberNames: string[]) {
      const choiceField = new XmlSchemaField(parent, 'choice', false);
      choiceField.wrapperKind = 'choice';
      choiceField.fields = memberNames.map((n) => new XmlSchemaField(choiceField, n, false));
      return choiceField;
    }

    it('should apply selection to a choice field', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = makeChoiceField(shipOrderField, ['email', 'phone']);
      shipOrderField.fields.push(choiceField);

      const selection: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 1 };
      const result = DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);

      expect(result).toBe(true);
      expect(choiceField.selectedMemberIndex).toBe(1);
    });

    it('should update document.definition.choiceSelections', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = makeChoiceField(shipOrderField, ['email', 'phone']);
      shipOrderField.fields.push(choiceField);

      const selection: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 0 };
      DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);

      expect(doc.definition.choiceSelections).toHaveLength(1);
      expect(doc.definition.choiceSelections![0]).toEqual(selection);
    });

    it('should overwrite existing selection with same schemaPath', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = makeChoiceField(shipOrderField, ['email', 'phone']);
      shipOrderField.fields.push(choiceField);

      const first: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 0 };
      DocumentUtilService.processChoiceSelection(doc, first, namespaceMap);

      const second: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 1 };
      DocumentUtilService.processChoiceSelection(doc, second, namespaceMap);

      expect(doc.definition.choiceSelections).toHaveLength(1);
      expect(doc.definition.choiceSelections![0].selectedMemberIndex).toBe(1);
      expect(choiceField.selectedMemberIndex).toBe(1);
    });
    it('should return false when applying same selectedMemberIndex (idempotency)', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = makeChoiceField(shipOrderField, ['email', 'phone']);
      shipOrderField.fields.push(choiceField);

      // Add a descendant choice to verify it's not invalidated
      const emailField = choiceField.fields[0];
      const nestedChoice = makeChoiceField(emailField, ['work', 'personal']);
      emailField.fields = [nestedChoice];

      const selection: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 0 };
      const nestedSelection: IChoiceSelection = {
        schemaPath: '/ns0:ShipOrder/{choice:0}/email/{choice:0}',
        selectedMemberIndex: 1,
      };

      // Apply initial selections
      DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);
      DocumentUtilService.processChoiceSelection(doc, nestedSelection, namespaceMap);

      expect(choiceField.selectedMemberIndex).toBe(0);
      expect(nestedChoice.selectedMemberIndex).toBe(1);
      expect(doc.definition.choiceSelections).toHaveLength(2);

      // Re-apply the same selection - should return false and not invalidate descendants
      const result = DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);

      expect(result).toBe(false);
      expect(choiceField.selectedMemberIndex).toBe(0);
      expect(nestedChoice.selectedMemberIndex).toBe(1); // Should remain unchanged
      expect(doc.definition.choiceSelections).toHaveLength(2); // Both selections still present
    });

    it('should handle nested choice (element inside choice member)', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const outerChoice = makeChoiceField(shipOrderField, []);
      const memberOption = new XmlSchemaField(outerChoice, 'ShipTo', false);
      const innerChoice = makeChoiceField(memberOption, ['cityOnly', 'fullAddress']);
      memberOption.fields = [innerChoice];
      outerChoice.fields = [memberOption];
      shipOrderField.fields.push(outerChoice);

      const selection: IChoiceSelection = {
        schemaPath: '/ns0:ShipOrder/{choice:0}/ShipTo/{choice:0}',
        selectedMemberIndex: 1,
      };
      DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);

      expect(innerChoice.selectedMemberIndex).toBe(1);
    });

    it('should handle directly nested choices (choice member is itself a choice)', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const outerChoice = makeChoiceField(shipOrderField, []);
      const innerChoice = makeChoiceField(outerChoice, ['optA', 'optB']);
      outerChoice.fields = [innerChoice];
      shipOrderField.fields.push(outerChoice);

      const selection: IChoiceSelection = {
        schemaPath: '/ns0:ShipOrder/{choice:0}/{choice:0}',
        selectedMemberIndex: 0,
      };
      DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);

      expect(innerChoice.selectedMemberIndex).toBe(0);
    });

    it('should return false for invalid schemaPath (field not found)', () => {
      const doc = TestUtil.createSourceOrderDoc();

      const selection: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/{choice:99}', selectedMemberIndex: 0 };
      const result = DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);

      expect(result).toBe(false);
      expect(doc.definition.choiceSelections).toBeUndefined();
    });

    it('should return false for out-of-bounds index', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = makeChoiceField(shipOrderField, ['email', 'phone']);
      shipOrderField.fields.push(choiceField);

      const selection: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 99 };
      const result = DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);

      expect(result).toBe(false);
      expect(choiceField.selectedMemberIndex).toBeUndefined();
      expect(doc.definition.choiceSelections).toBeUndefined();
    });

    it('should return false for path that resolves to non-choice field', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const selection: IChoiceSelection = { schemaPath: '/ns0:ShipOrder/ns0:OrderPerson', selectedMemberIndex: 0 };
      const result = DocumentUtilService.processChoiceSelection(doc, selection, namespaceMap);

      expect(result).toBe(false);
      expect(doc.definition.choiceSelections).toBeUndefined();
    });

    it('should handle two sibling choices independently', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choice0 = makeChoiceField(shipOrderField, ['optA', 'optB']);
      const choice1 = makeChoiceField(shipOrderField, ['optX', 'optY']);
      shipOrderField.fields.push(choice0, choice1);

      DocumentUtilService.processChoiceSelection(
        doc,
        { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 0 },
        namespaceMap,
      );
      DocumentUtilService.processChoiceSelection(
        doc,
        { schemaPath: '/ns0:ShipOrder/{choice:1}', selectedMemberIndex: 1 },
        namespaceMap,
      );

      expect(choice0.selectedMemberIndex).toBe(0);
      expect(choice1.selectedMemberIndex).toBe(1);
      expect(doc.definition.choiceSelections).toHaveLength(2);
    });

    it('should correctly index choices when non-choice fields are interspersed', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const elementA = new XmlSchemaField(shipOrderField, 'ElementA', false);
      const choice0 = makeChoiceField(shipOrderField, ['optA', 'optB']);
      const elementB = new XmlSchemaField(shipOrderField, 'ElementB', false);
      const choice1 = makeChoiceField(shipOrderField, ['optX', 'optY']);
      shipOrderField.fields.push(elementA, choice0, elementB, choice1);

      DocumentUtilService.processChoiceSelection(
        doc,
        { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 0 },
        namespaceMap,
      );
      DocumentUtilService.processChoiceSelection(
        doc,
        { schemaPath: '/ns0:ShipOrder/{choice:1}', selectedMemberIndex: 1 },
        namespaceMap,
      );

      expect(choice0.selectedMemberIndex).toBe(0);
      expect(choice1.selectedMemberIndex).toBe(1);
    });
  });

  describe('removeChoiceSelection()', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };

    it('should remove selection from document.definition, clear selectedMemberIndex, and return true', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      choiceField.fields = [
        new XmlSchemaField(choiceField, 'email', false),
        new XmlSchemaField(choiceField, 'phone', false),
      ];
      shipOrderField.fields.push(choiceField);

      DocumentUtilService.processChoiceSelection(
        doc,
        { schemaPath: '/ns0:ShipOrder/{choice:0}', selectedMemberIndex: 1 },
        namespaceMap,
      );
      expect(choiceField.selectedMemberIndex).toBe(1);
      expect(doc.definition.choiceSelections).toHaveLength(1);

      const result = DocumentUtilService.removeChoiceSelection(doc, '/ns0:ShipOrder/{choice:0}', namespaceMap);

      expect(result).toBe(true);
      expect(choiceField.selectedMemberIndex).toBeUndefined();
      expect(doc.definition.choiceSelections).toHaveLength(0);
    });

    it('should return false when schemaPath does not exist in selections', () => {
      const doc = TestUtil.createSourceOrderDoc();

      const result = DocumentUtilService.removeChoiceSelection(doc, '/ns0:ShipOrder/{choice:99}', namespaceMap);

      expect(result).toBe(false);
      expect(doc.definition.choiceSelections).toBeUndefined();
    });

    it('should return false when choiceSelections is undefined', () => {
      const doc = TestUtil.createSourceOrderDoc();
      delete doc.definition.choiceSelections;

      const result = DocumentUtilService.removeChoiceSelection(doc, '/ns0:ShipOrder/{choice:0}', namespaceMap);

      expect(result).toBe(false);
    });
  });

  describe('applySubstitutionToField()', () => {
    it('should apply substitute info to the field and capture original state', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      const originalName = field.name;
      const originalType = field.type;

      const info: IFieldSubstituteInfo = {
        qname: new QName('http://www.example.com/SUBSTITUTION', 'Cat', 'sub'),
        displayName: 'Cat',
        type: Types.Container,
        typeQName: null,
        namedTypeFragmentRefs: ['someRef'],
      };

      DocumentUtilService.applySubstitutionToField(field, info);

      expect(field.name).toBe('Cat');
      expect(field.namespaceURI).toBe('http://www.example.com/SUBSTITUTION');
      expect(field.type).toBe(Types.Container);
      expect(field.typeOverride).toBe(FieldOverrideVariant.SUBSTITUTION);
      expect(field.namedTypeFragmentRefs).toEqual(['someRef']);
      expect(field.fields).toHaveLength(0);
      expect(field.originalField?.name).toBe(originalName);
      expect(field.originalField?.type).toBe(originalType);
    });

    it('should not overwrite originalField if already captured', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      field.originalField = {
        name: 'OriginalName',
        displayName: 'OriginalName',
        namespaceURI: '',
        namespacePrefix: null,
        type: Types.String,
        typeQName: null,
        namedTypeFragmentRefs: [],
      };

      const info: IFieldSubstituteInfo = {
        qname: new QName(null, 'Cat'),
        displayName: 'Cat',
        type: Types.Container,
        typeQName: null,
        namedTypeFragmentRefs: [],
      };
      DocumentUtilService.applySubstitutionToField(field, info);

      expect(field.originalField.name).toBe('OriginalName');
    });

    it('should clear isAbstractType after substitution and capture in originalField', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      field.isAbstractType = true;

      const info: IFieldSubstituteInfo = {
        qname: new QName(null, 'Cat'),
        displayName: 'Cat',
        type: Types.Container,
        typeQName: null,
        namedTypeFragmentRefs: [],
      };

      DocumentUtilService.applySubstitutionToField(field, info);

      expect(field.isAbstractType).toBeUndefined();
      expect(field.originalField?.isAbstractType).toBe(true);
    });
  });

  describe('restoreOriginalField() - recursive child revert', () => {
    it('should revert independently-overridden children when ancestor substitution is reverted', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const parentField = doc.fields[0];

      const childField = new XmlSchemaField(parentField, 'inlineChild', false);
      childField.type = Types.String;
      parentField.fields.push(childField);
      parentField.namedTypeFragmentRefs = [];

      const substituteInfo: IFieldSubstituteInfo = {
        qname: new QName(null, 'Substitute'),
        displayName: 'Substitute',
        type: Types.Container,
        typeQName: null,
        namedTypeFragmentRefs: [],
      };

      childField.originalField = {
        name: 'inlineChild',
        displayName: 'inlineChild',
        namespaceURI: childField.namespaceURI,
        namespacePrefix: childField.namespacePrefix,
        type: Types.String,
        typeQName: null,
        namedTypeFragmentRefs: [],
        fields: [],
      };
      childField.type = Types.Integer;
      childField.typeQName = new QName(null, 'integer');
      childField.typeOverride = FieldOverrideVariant.FORCE;
      childField.fields = [];
      childField.namedTypeFragmentRefs = [];
      expect(childField.type).toBe(Types.Integer);
      expect(childField.typeOverride).toBe(FieldOverrideVariant.FORCE);

      DocumentUtilService.applySubstitutionToField(parentField, substituteInfo);

      DocumentUtilService.restoreOriginalField(parentField);

      const restoredChild = parentField.fields.find((f) => f.name === 'inlineChild');
      expect(restoredChild).toBeDefined();
      expect(restoredChild!.type).toBe(Types.String);
      expect(restoredChild!.typeOverride).toBe(FieldOverrideVariant.NONE);
      expect(restoredChild!.originalField).toBeUndefined();
    });

    it('should restore children that were visible before the override when field was expanded first', () => {
      const testDoc = TestUtil.createSourceOrderDoc();
      const fragmentChild = new XmlSchemaField(testDoc, 'fragmentChild', false);
      fragmentChild.type = Types.String;
      testDoc.namedTypeFragments['myFragment'] = {
        type: Types.Container,
        minOccurs: 1,
        maxOccurs: 1,
        namedTypeFragmentRefs: [],
        fields: [fragmentChild],
      };

      const refField = new XmlSchemaField(testDoc.fields[0], 'refField', false);
      refField.type = Types.Container;
      refField.namedTypeFragmentRefs = ['myFragment'];
      refField.fields = [];
      testDoc.fields[0].fields.push(refField);

      DocumentUtilService.resolveTypeFragment(refField);
      expect(refField.fields).toHaveLength(1);
      expect(refField.originalField?.fields).toHaveLength(1);

      const substituteInfo: IFieldSubstituteInfo = {
        qname: new QName(null, 'Substitute'),
        displayName: 'Substitute',
        type: Types.Container,
        typeQName: null,
        namedTypeFragmentRefs: [],
      };

      DocumentUtilService.applySubstitutionToField(refField, substituteInfo);
      expect(refField.originalField?.fields).toHaveLength(1);

      DocumentUtilService.restoreOriginalField(refField);

      expect(refField.name).toBe('refField');
      expect(refField.fields).toHaveLength(1);
      expect(refField.fields[0].name).toBe('fragmentChild');
    });

    it('should restore isAbstractType after substitution revert', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const field = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      field.isAbstractType = true;

      const substituteInfo: IFieldSubstituteInfo = {
        qname: new QName(null, 'Cat'),
        displayName: 'Cat',
        type: Types.String,
        typeQName: null,
        namedTypeFragmentRefs: [],
      };

      DocumentUtilService.applySubstitutionToField(field, substituteInfo);
      expect(field.isAbstractType).toBeUndefined();

      DocumentUtilService.restoreOriginalField(field);

      expect(field.name).toBe('OrderPerson');
      expect(field.isAbstractType).toBe(true);
      expect(field.typeOverride).toBe(FieldOverrideVariant.NONE);
      expect(field.originalField).toBeUndefined();
    });

    it('should keep the scoped fragment key and expose the children when restoring a container field without a snapshot', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'LazyLoadingTest.xsd': getLazyLoadingTestXsd() },
        { namespaceUri: 'http://www.example.com/LAZYTEST', name: 'Root' },
      );
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      const doc = result.document!;
      const personField = doc.fields[0].fields.find((f) => f.name === 'Person')!;
      expect(personField).toBeDefined();
      DocumentUtilService.resolveTypeFragment(personField);

      const field = personField.fields.find((f) => f.name === 'Address')!;
      expect(field).toBeDefined();
      expect(field.originalField).toBeUndefined();
      const scopedKey = 'LazyLoadingTest.xsd#{http://www.example.com/LAZYTEST}AddressType';
      expect(field.namedTypeFragmentRefs).toEqual([scopedKey]);

      DocumentUtilService.restoreOriginalField(field);

      expect(field.type).toBe(Types.Container);
      expect(field.namedTypeFragmentRefs).toEqual([scopedKey]);
      DocumentUtilService.resolveTypeFragment(field);
      expect(field.fields.length).toBeGreaterThan(0);
    });
  });

  describe('processFieldSubstitution()', () => {
    it('should resolve and apply substitution when field and info are found', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const substitution: IFieldSubstitution = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        name: 'ns0:Cat',
        originalName: 'ns0:OrderPerson',
      };
      const info: IFieldSubstituteInfo = {
        qname: new QName(null, 'Cat'),
        displayName: 'Cat',
        type: Types.Container,
        typeQName: null,
        namedTypeFragmentRefs: [],
      };
      const resolveSubstituteFn = vi.fn().mockReturnValue(info);

      DocumentUtilService.processFieldSubstitution(doc, substitution, namespaceMap, resolveSubstituteFn);

      const field = doc.fields[0].fields.find((f) => f.name === 'Cat');
      expect(field).toBeDefined();
      expect(field?.typeOverride).toBe(FieldOverrideVariant.SUBSTITUTION);
    });

    it('should do nothing when field is not found', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const substitution: IFieldSubstitution = {
        schemaPath: '/ns0:ShipOrder/NonExistent',
        name: 'Cat',
        originalName: 'NonExistent',
      };
      const resolveSubstituteFn = vi.fn();

      DocumentUtilService.processFieldSubstitution(doc, substitution, {}, resolveSubstituteFn);

      expect(resolveSubstituteFn).not.toHaveBeenCalled();
    });

    it('should do nothing when resolveSubstituteFn returns undefined', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test' };
      const substitution: IFieldSubstitution = {
        schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
        name: 'Cat',
        originalName: 'ns0:OrderPerson',
      };
      const resolveSubstituteFn = vi.fn().mockReturnValue(undefined);
      const field = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      const originalType = field.type;

      DocumentUtilService.processFieldSubstitution(doc, substitution, namespaceMap, resolveSubstituteFn);

      expect(field.type).toBe(originalType);
      expect(field.typeOverride).toBe(FieldOverrideVariant.NONE);
    });
  });

  describe('getSelectedMember()', () => {
    it('should return selected member by index for choice wrappers', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const choiceField = new XmlSchemaField(doc.fields[0], '__choice__', false);
      choiceField.wrapperKind = 'choice';
      const member0 = new XmlSchemaField(choiceField, 'email', false);
      const member1 = new XmlSchemaField(choiceField, 'phone', false);
      choiceField.fields = [member0, member1];
      choiceField.selectedMemberIndex = 1;

      const result = DocumentUtilService.getSelectedMember(choiceField);

      expect(result).toBe(member1);
    });

    it('should return selected member by QName for abstract wrappers', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const abstractField = new XmlSchemaField(doc.fields[0], 'AbstractAnimal', false);
      abstractField.wrapperKind = 'abstract';
      const cat = new XmlSchemaField(abstractField, 'Cat', false);
      cat.namespaceURI = 'http://example.com/test';
      const dog = new XmlSchemaField(abstractField, 'Dog', false);
      dog.namespaceURI = 'http://example.com/test';
      abstractField.fields = [cat, dog];
      abstractField.selectedMemberQName = new QName('http://example.com/test', 'Cat');

      const result = DocumentUtilService.getSelectedMember(abstractField);

      expect(result).toBe(cat);
    });

    it('should return undefined when no selection for abstract wrapper', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const abstractField = new XmlSchemaField(doc.fields[0], 'AbstractAnimal', false);
      abstractField.wrapperKind = 'abstract';
      const cat = new XmlSchemaField(abstractField, 'Cat', false);
      abstractField.fields = [cat];

      const result = DocumentUtilService.getSelectedMember(abstractField);

      expect(result).toBeUndefined();
    });

    it('should return undefined when QName does not match any child', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const abstractField = new XmlSchemaField(doc.fields[0], 'AbstractAnimal', false);
      abstractField.wrapperKind = 'abstract';
      const cat = new XmlSchemaField(abstractField, 'Cat', false);
      cat.namespaceURI = 'http://example.com/test';
      abstractField.fields = [cat];
      abstractField.selectedMemberQName = new QName('http://example.com/test', 'Dog');

      const result = DocumentUtilService.getSelectedMember(abstractField);

      expect(result).toBeUndefined();
    });

    it('should return undefined for non-wrapper fields', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const normalField = new XmlSchemaField(doc.fields[0], 'normalField', false);

      const result = DocumentUtilService.getSelectedMember(normalField);

      expect(result).toBeUndefined();
    });
  });

  describe('processOverrides() with substitutions', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };

    it('should apply substitutions before type overrides at same depth', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const substitutions: IFieldSubstitution[] = [
        { schemaPath: '/ns0:ShipOrder/ns0:OrderPerson', name: 'ns0:Cat', originalName: 'ns0:OrderPerson' },
      ];
      const typeOverrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/ShipTo',
          type: 'xs:string',
          originalType: 'container',
          variant: FieldOverrideVariant.FORCE,
        },
      ];
      const resolveSpy = vi.spyOn(SchemaPathService, 'resolveField');

      try {
        DocumentUtilService.processOverrides(
          doc,
          { fieldTypeOverrides: typeOverrides, fieldSubstitutions: substitutions },
          namespaceMap,
          { parseTypeOverride: XmlSchemaTypesService.parseTypeOverride, resolveSubstituteFn: () => undefined },
        );

        const resolvedPaths = resolveSpy.mock.calls.map(([, schemaPath]) => schemaPath);
        expect(resolvedPaths.indexOf('/ns0:ShipOrder/ns0:OrderPerson')).toBeGreaterThanOrEqual(0);
        expect(resolvedPaths.indexOf('/ns0:ShipOrder/ns0:OrderPerson')).toBeLessThan(
          resolvedPaths.indexOf('/ns0:ShipOrder/ShipTo'),
        );
      } finally {
        resolveSpy.mockRestore();
      }
    });
  });

  describe('invalidateDescendants() with fieldSubstitutions', () => {
    it('should remove fieldSubstitutions that are descendants of the given path', () => {
      const doc = TestUtil.createSourceOrderDoc();
      doc.definition.fieldSubstitutions = [
        { schemaPath: '/ns0:ShipOrder/ns0:OrderPerson', name: 'Cat', originalName: 'ns0:OrderPerson' },
        { schemaPath: '/ns0:ShipOrder/ShipTo/Element', name: 'Dog', originalName: 'Element' },
      ];

      DocumentUtilService.invalidateDescendants(doc, '/ns0:ShipOrder/ShipTo');

      expect(doc.definition.fieldSubstitutions).toHaveLength(1);
      expect(doc.definition.fieldSubstitutions[0].schemaPath).toBe('/ns0:ShipOrder/ns0:OrderPerson');
    });

    it('should handle undefined fieldSubstitutions without errors', () => {
      const doc = TestUtil.createSourceOrderDoc();
      delete doc.definition.fieldSubstitutions;

      expect(() => {
        DocumentUtilService.invalidateDescendants(doc, '/ns0:ShipOrder');
      }).not.toThrow();
    });
  });

  describe('type override with supplementary schema (extension type)', () => {
    const NS = 'http://www.example.com/LAZYTEST';

    function createLazyLoadingDoc() {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'LazyLoadingTest.xsd': getLazyLoadingTestXsd() },
        { namespaceUri: NS, name: 'Root' },
      );
      const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
      expect(result.validationStatus).toBe('success');
      return result.document!;
    }

    it('should populate DetailedAddressType fragment with base + extension fields after uploading extension schema', () => {
      const doc = createLazyLoadingDoc();

      // Upload extension schema
      XmlSchemaDocumentService.addSchemaFiles(doc, {
        'LazyLoadingTestExtensions.xsd': getLazyLoadingTestExtensionsXsd(),
      });

      // Verify the fragment exists and has fields
      const fragmentKey = XmlSchemaDocumentUtilService.buildTypeFragmentKey(
        'LazyLoadingTestExtensions.xsd',
        new QName(NS, 'DetailedAddressType'),
      );
      const fragment = doc.namedTypeFragments[fragmentKey];
      expect(fragment).toBeDefined();
      expect(fragment.fields.length).toBeGreaterThan(0);

      // Should have base type fields (Street, City, ZipCode) + extension fields (Country, PostalBox)
      const fieldNames = fragment.fields.map((f) => f.name);
      expect(fieldNames).toContain('Street');
      expect(fieldNames).toContain('City');
      expect(fieldNames).toContain('ZipCode');
      expect(fieldNames).toContain('Country');
      expect(fieldNames).toContain('PostalBox');
    });

    it('should resolve extension type children after type override and resolveTypeFragment', () => {
      const doc = createLazyLoadingDoc();
      const namespaceMap = { tns: NS };

      // Upload extension schema
      XmlSchemaDocumentService.addSchemaFiles(doc, {
        'LazyLoadingTestExtensions.xsd': getLazyLoadingTestExtensionsXsd(),
      });

      // Find the Address field under Person
      const root = doc.fields[0];
      DocumentUtilService.resolveTypeFragment(root);
      const person = root.fields.find((f) => f.name === 'Person');
      expect(person).toBeDefined();
      DocumentUtilService.resolveTypeFragment(person!);
      const address = person!.fields.find((f) => f.name === 'Address');
      expect(address).toBeDefined();
      expect(address!.type).toBe(Types.Container);

      // Apply type override to DetailedAddressType
      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/tns:Root/tns:Person/tns:Address',
          type: 'tns:DetailedAddressType',
          originalType: 'tns:USAddressType',
          variant: FieldOverrideVariant.SAFE,
        },
      ];
      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      // After override, type fragment is eagerly resolved, so children are immediately available
      expect(address!.namedTypeFragmentRefs).toHaveLength(0); // Cleared after resolution
      expect(address!.type).toBe(Types.Container);
      expect(address!.fields.length).toBeGreaterThan(0); // Children already populated

      // Verify field has children from the extension type
      const childNames = address!.fields.map((f) => f.name);
      expect(childNames).toContain('Street');
      expect(childNames).toContain('City');
      expect(childNames).toContain('ZipCode');
      expect(childNames).toContain('Country');
      expect(childNames).toContain('PostalBox');

      // Verify the field type is still Container after adoption
      expect(address!.type).toBe(Types.Container);
    });

    it('should show overridden field children in tree rebuild (full TreeParsingService flow)', () => {
      const doc = createLazyLoadingDoc();
      const namespaceMap = { tns: NS };

      // Upload extension schema
      XmlSchemaDocumentService.addSchemaFiles(doc, {
        'LazyLoadingTestExtensions.xsd': getLazyLoadingTestExtensionsXsd(),
      });

      // Build initial tree (simulates what SourcePanel does)
      const nodeData = new DocumentNodeData(doc);
      const tree = new DocumentTree(nodeData);
      TreeParsingService.parseTree(tree);

      // Verify initial structure: Root > Person > Address > [Street, City, ZipCode]
      const rootTreeNode = tree.root.children[0]; // Root element
      expect(rootTreeNode).toBeDefined();
      const personTreeNode = rootTreeNode.children.find((c) => c.nodeData.title === 'Person');
      expect(personTreeNode).toBeDefined();
      const addressTreeNode = personTreeNode!.children.find((c) => c.nodeData.title === 'Address');
      expect(addressTreeNode).toBeDefined();
      expect(addressTreeNode!.children).toHaveLength(3); // Street, City, ZipCode

      // Get the actual field to apply override
      const root = doc.fields[0];
      const person = root.fields.find((f) => f.name === 'Person');
      const address = person!.fields.find((f) => f.name === 'Address');

      // Apply type override to DetailedAddressType
      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/tns:Root/tns:Person/tns:Address',
          type: 'tns:DetailedAddressType',
          originalType: 'tns:USAddressType',
          variant: FieldOverrideVariant.SAFE,
        },
      ];
      DocumentUtilService.processTypeOverrides(doc, overrides, namespaceMap, XmlSchemaTypesService.parseTypeOverride);

      // Verify override was applied - eager resolution populates children immediately
      expect(address!.fields).toHaveLength(5);
      expect(address!.namedTypeFragmentRefs).toHaveLength(0);

      // Rebuild tree (simulates what happens after document reference change)
      const newNodeData = new DocumentNodeData(doc);
      const newTree = new DocumentTree(newNodeData);
      TreeParsingService.parseTree(newTree);

      // Verify new tree: Root > Person > Address > [Street, City, ZipCode, Country, PostalBox]
      const newRootTreeNode = newTree.root.children[0];
      expect(newRootTreeNode).toBeDefined();
      const newPersonTreeNode = newRootTreeNode.children.find((c) => c.nodeData.title === 'Person');
      expect(newPersonTreeNode).toBeDefined();
      const newAddressTreeNode = newPersonTreeNode!.children.find((c) => c.nodeData.title === 'Address');
      expect(newAddressTreeNode).toBeDefined();
      expect(newAddressTreeNode!.children.length).toBeGreaterThanOrEqual(5);
      const childTitles = newAddressTreeNode!.children.map((c) => c.nodeData.title);
      expect(childTitles).toContain('Street');
      expect(childTitles).toContain('City');
      expect(childTitles).toContain('ZipCode');
      expect(childTitles).toContain('Country');
      expect(childTitles).toContain('PostalBox');

      // Also verify the field type
      const newAddressField = VisualizationUtilService.getField(newAddressTreeNode!.nodeData);
      expect(newAddressField?.type).toBe(Types.Container);
    });

    it('should resolve the fragment through the refs returned by parseTypeOverride', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const orderPerson = doc.fields[0].fields.find((f) => f.name === 'OrderPerson')!;
      const qName = new QName('http://example.com', 'CustomType');
      const scopedKey = `Other.xsd#${qName.toString()}`;
      const childField = new XmlSchemaField(doc, 'child', false);
      childField.type = Types.String;

      doc.namedTypeFragments[scopedKey] = {
        fields: [childField],
        namedTypeFragmentRefs: [],
      };

      const overrides: IFieldTypeOverride[] = [
        {
          schemaPath: '/ns0:ShipOrder/ns0:OrderPerson',
          type: 'CustomType',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.SAFE,
        },
      ];
      DocumentUtilService.processTypeOverrides(doc, overrides, { ns0: 'io.kaoto.datamapper.poc.test' }, () => ({
        type: Types.Container,
        typeQName: qName,
        variant: FieldOverrideVariant.SAFE,
        namedTypeFragmentRefs: [scopedKey],
      }));

      expect(orderPerson.fields.map((f) => f.name)).toEqual(['child']);
    });
  });
});
