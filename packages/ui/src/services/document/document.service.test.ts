import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentInitializationModel,
  DocumentType,
  FieldCardinality,
  IDocument,
  IField,
  IParentType,
  Occurrence,
  PathSegment,
  PrimitiveDocument,
  RootElementOption,
  Types,
} from '../../models/datamapper';
import { IFieldSubstitution } from '../../models/datamapper/metadata';
import { NS_XML_SCHEMA } from '../../models/datamapper/standard-namespaces';
import { FieldOverrideVariant } from '../../models/datamapper/types';
import { PathExpression } from '../../models/datamapper/xpath';
import { IMetadataApi } from '../../providers';
import { findField, parseXsdDocument } from '../../stubs/datamapper/cardinality-test-helpers';
import {
  getCartJsonSchema,
  getChoiceRepeatingAbstractXsd,
  getChoiceRepeatingMemberXsd,
  getExtensionSimpleXsd,
  getMultipleElementsXsd,
  getOptionalWrapperMembersXsd,
  getTestDocumentXsd,
  TestUtil,
} from '../../stubs/datamapper/data-mapper';
import { MaxOccursType } from '../../xml-schema-ts/constants';
import { DocumentService } from './document.service';
import { DocumentUtilService } from './document-util.service';
import { JsonSchemaDocument } from './json-schema/json-schema-document.model';
import { XmlSchemaDocument, XmlSchemaField } from './xml-schema/xml-schema-document.model';
import { XmlSchemaDocumentService } from './xml-schema/xml-schema-document.service';

describe('DocumentService', () => {
  const sourceDoc = TestUtil.createSourceOrderDoc();
  const targetDoc = TestUtil.createTargetOrderDoc();
  const namespaces = { kaoto: 'io.kaoto.datamapper.poc.test' };

  describe('createDocument()', () => {
    it('should create a XML schema document', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
                   <xs:element name="test" type="xs:string" />
                 </xs:schema>`),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['test.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      expect(result.document instanceof XmlSchemaDocument).toBeTruthy();
      expect(result.documentDefinition).toBeDefined();
      expect(result.documentDefinition?.documentType).toBe(DocumentType.SOURCE_BODY);
      expect(result.documentDefinition?.definitionType).toBe(DocumentDefinitionType.XML_SCHEMA);
      expect(result.rootElementOptions).toBeDefined();
      expect(result.rootElementOptions?.length).toBe(1);
    });

    it('should create XML schema document with multiple root elements', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getMultipleElementsXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'multiple',
        ['MultipleElements.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      expect(result.document instanceof XmlSchemaDocument).toBeTruthy();
      expect(result.rootElementOptions).toBeDefined();
      expect(result.rootElementOptions?.length).toBe(3);

      expect(result.rootElementOptions).toEqual([
        { name: 'Order', namespaceUri: 'io.kaoto.datamapper.test.multiple', entrySchemaFile: 'MultipleElements.xsd' },
        { name: 'Invoice', namespaceUri: 'io.kaoto.datamapper.test.multiple', entrySchemaFile: 'MultipleElements.xsd' },
        {
          name: 'Shipment',
          namespaceUri: 'io.kaoto.datamapper.test.multiple',
          entrySchemaFile: 'MultipleElements.xsd',
        },
      ]);
    });

    it('should return error if XML schema is not parseable', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(JSON.stringify({ type: 'string' })),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['test.xsd'],
      );

      expect(result.validationStatus).toBe('error');
      expect(result.errors?.length).toBeGreaterThan(0);
      expect(result.document).toBeUndefined();
      expect(result.documentDefinition).toBeDefined();
    });

    it('should create a JSON schema document', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(JSON.stringify({ type: 'string' })),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.JSON_SCHEMA,
        'test',
        ['test.json'],
      );

      expect(result.validationStatus).toBe('success');
      expect(result.document instanceof JsonSchemaDocument).toBeTruthy();
      expect(result.documentDefinition).toBeDefined();
      expect(result.documentDefinition?.documentType).toBe(DocumentType.SOURCE_BODY);
      expect(result.documentDefinition?.definitionType).toBe(DocumentDefinitionType.JSON_SCHEMA);
    });

    it('should return error if JSON schema is not parseable', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
                   <xs:element name="test" type="xs:string" />
                 </xs:schema>`),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.JSON_SCHEMA,
        'test',
        ['test.json'],
      );

      expect(result.validationStatus).toBe('error');
      expect(result.errors?.length).toBeGreaterThan(0);
      expect(result.document).toBeUndefined();
      expect(result.documentDefinition).toBeUndefined();
    });

    it('should return error if file content is empty', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(''),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['test.xsd'],
      );

      expect(result.validationStatus).toBe('error');
      expect(result.errors![0].message).toBe("There's no top level Element in the schema");
      expect(result.document).toBeUndefined();
      expect(result.documentDefinition).toBeDefined();
    });
  });

  describe('registerSchemaNamespaces()', () => {
    const createXmlDoc = (schemaContent: string) => {
      const def = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'schema.xsd': schemaContent },
      );
      return XmlSchemaDocumentService.createXmlSchemaDocument(def).document!;
    };

    it('should register schema-declared prefixes like tns', () => {
      const doc = createXmlDoc(getMultipleElementsXsd());
      const map: Record<string, string> = {};
      DocumentService.registerSchemaNamespaces(doc, map);
      expect(map['tns']).toBe('io.kaoto.datamapper.test.multiple');
    });

    it('should not overwrite an existing prefix key in namespaceMap', () => {
      const doc = createXmlDoc(getMultipleElementsXsd());
      const map: Record<string, string> = { tns: 'http://existing.com' };
      DocumentService.registerSchemaNamespaces(doc, map);
      expect(map['tns']).toBe('http://existing.com');
    });

    it('should not add a schema prefix when its URI is already bound under another prefix', () => {
      const doc = createXmlDoc(getTestDocumentXsd());
      const map: Record<string, string> = { custom: 'io.kaoto.datamapper.poc.test' };
      DocumentService.registerSchemaNamespaces(doc, map);
      expect(map['ns0']).toBeUndefined();
      expect(map['custom']).toBe('io.kaoto.datamapper.poc.test');
    });

    it('should skip standard schema URIs (xs/xsd), xml prefix, and default namespace', () => {
      const extDoc = createXmlDoc(getExtensionSimpleXsd());
      const map1: Record<string, string> = {};
      DocumentService.registerSchemaNamespaces(extDoc, map1);
      expect(map1).toEqual({});

      const inlineXmlPrefixDoc = createXmlDoc(`<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xml="http://www.w3.org/XML/1998/namespace" targetNamespace="http://example.com/test">
  <xs:element name="Root" type="xs:string"/>
</xs:schema>`);
      const map2: Record<string, string> = {};
      DocumentService.registerSchemaNamespaces(inlineXmlPrefixDoc, map2);
      expect(map2).toEqual({});
    });

    it('should be a no-op for non-XmlSchemaDocument instances', () => {
      const primDoc = DocumentService.createPrimitiveDocument(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.Primitive,
        'test',
      ).document!;
      const primMap: Record<string, string> = {};
      DocumentService.registerSchemaNamespaces(primDoc, primMap);
      expect(primMap).toEqual({});

      const jsonDoc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.JSON_SCHEMA, 'test', {}),
      );
      const jsonMap: Record<string, string> = {};
      DocumentService.registerSchemaNamespaces(jsonDoc, jsonMap);
      expect(jsonMap).toEqual({});
    });

    it('should be idempotent when called multiple times', () => {
      const doc = createXmlDoc(getMultipleElementsXsd());
      const map: Record<string, string> = {};
      DocumentService.registerSchemaNamespaces(doc, map);
      DocumentService.registerSchemaNamespaces(doc, map);
      expect(map).toEqual({ tns: 'io.kaoto.datamapper.test.multiple' });
    });
  });

  describe('registerAllSchemaNamespaces()', () => {
    const createXmlDoc = (schemaContent: string) => {
      const def = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'schema.xsd': schemaContent },
      );
      return XmlSchemaDocumentService.createXmlSchemaDocument(def).document!;
    };

    it('should register schema namespaces with priority: targetBody > sourceBody > sourceParameters', () => {
      const targetDoc = createXmlDoc(`<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:ns="http://example.com/target" targetNamespace="http://example.com/target">
  <xs:element name="TargetRoot" type="xs:string"/>
</xs:schema>`);

      const sourceDoc = createXmlDoc(`<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:ns="http://example.com/source" xmlns:src="http://example.com/source-unique" targetNamespace="http://example.com/source">
  <xs:element name="SourceRoot" type="xs:string"/>
</xs:schema>`);

      const paramDoc = createXmlDoc(`<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:ns="http://example.com/param" xmlns:param="http://example.com/param-unique" targetNamespace="http://example.com/param">
  <xs:element name="ParamRoot" type="xs:string"/>
</xs:schema>`);

      const paramMap = new Map<string, IDocument>([['p1', paramDoc]]);
      const namespaceMap: Record<string, string> = {};

      DocumentService.registerAllSchemaNamespaces(namespaceMap, targetDoc, sourceDoc, paramMap);

      // Target document's binding for 'ns' wins
      expect(namespaceMap['ns']).toBe('http://example.com/target');
      // Source unique prefix registered
      expect(namespaceMap['src']).toBe('http://example.com/source-unique');
      // Parameter unique prefix registered
      expect(namespaceMap['param']).toBe('http://example.com/param-unique');
    });

    it('should handle missing or primitive documents gracefully', () => {
      const namespaceMap: Record<string, string> = {};
      DocumentService.registerAllSchemaNamespaces(namespaceMap, undefined, undefined, undefined);
      expect(namespaceMap).toEqual({});
    });
  });

  describe('createPrimitiveDocument()', () => {
    it('should create a primitive document', () => {
      const result = DocumentService.createPrimitiveDocument(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.Primitive,
        'test',
      );
      expect(result.validationStatus).toBe('success');
      expect(result.document instanceof PrimitiveDocument).toBeTruthy();
      expect(result.document?.documentId).toBe('test');
      expect(result.documentDefinition).toBeDefined();
      expect(result.documentDefinition?.documentType).toBe(DocumentType.SOURCE_BODY);
      expect(result.documentDefinition?.definitionType).toBe(DocumentDefinitionType.Primitive);
      expect(result.documentDefinition?.name).toBe('test');
    });

    it('should create a primitive document for a param', () => {
      const result = DocumentService.createPrimitiveDocument(
        DocumentType.PARAM,
        DocumentDefinitionType.Primitive,
        'test',
      );
      expect(result.validationStatus).toBe('success');
      expect(result.document instanceof PrimitiveDocument).toBeTruthy();
      expect(result.document?.documentId).toBe('test');
      expect(result.documentDefinition).toBeDefined();
      expect(result.documentDefinition?.documentType).toBe(DocumentType.PARAM);
      expect(result.documentDefinition?.definitionType).toBe(DocumentDefinitionType.Primitive);
      expect(result.documentDefinition?.name).toBe('test');
    });
  });

  describe('hasField()', () => {
    it('should return true for a field belonging to the document and false for one that does not', () => {
      expect(DocumentService.hasField(sourceDoc, sourceDoc.fields[0].fields[0])).toBeTruthy();
      expect(DocumentService.hasField(sourceDoc, targetDoc.fields[0].fields[0])).toBeFalsy();
    });

    it('should recognize a field nested inside a choice compositor as a descendant', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      const emailField = new XmlSchemaField(choiceField, 'email', false);
      choiceField.fields = [emailField];
      shipOrderField.fields.push(choiceField);

      expect(DocumentService.hasField(doc, emailField)).toBeTruthy();
    });
  });

  describe('getCompatibleField()', () => {
    it('should find a compatible field when the matching field is inside a choice compositor in the target document', () => {
      const srcDoc = TestUtil.createSourceOrderDoc();
      const tgtDoc = TestUtil.createTargetOrderDoc();
      const srcShipOrderField = srcDoc.fields[0];
      const srcEmailField = new XmlSchemaField(srcShipOrderField, 'email', false);
      srcShipOrderField.fields.push(srcEmailField);

      const tgtShipOrderField = tgtDoc.fields[0];
      const tgtChoiceField = new XmlSchemaField(tgtShipOrderField, 'choice', false);
      tgtChoiceField.wrapperKind = 'choice';
      const tgtEmailField = new XmlSchemaField(tgtChoiceField, 'email', false);
      tgtChoiceField.fields = [tgtEmailField];
      tgtShipOrderField.fields.push(tgtChoiceField);

      const result = DocumentService.getCompatibleField(tgtDoc, srcEmailField);

      expect(result?.name).toBe('email');
    });

    it('should find a compatible field when the matching field is inside a nested choice compositor', () => {
      const srcDoc = TestUtil.createSourceOrderDoc();
      const tgtDoc = TestUtil.createTargetOrderDoc();
      const srcShipOrderField = srcDoc.fields[0];
      const srcTargetField = new XmlSchemaField(srcShipOrderField, 'payload', false);
      srcShipOrderField.fields.push(srcTargetField);

      const tgtShipOrderField = tgtDoc.fields[0];
      const outerChoice = new XmlSchemaField(tgtShipOrderField, 'choice', false);
      outerChoice.wrapperKind = 'choice';
      const innerChoice = new XmlSchemaField(outerChoice, 'choice', false);
      innerChoice.wrapperKind = 'choice';
      const tgtPayloadField = new XmlSchemaField(innerChoice, 'payload', false);
      innerChoice.fields = [tgtPayloadField];
      outerChoice.fields = [innerChoice];
      tgtShipOrderField.fields.push(outerChoice);

      const result = DocumentService.getCompatibleField(tgtDoc, srcTargetField);

      expect(result?.name).toBe('payload');
    });

    it('should find email in the correct choice compositor when matched by positional index', () => {
      const srcDoc = TestUtil.createSourceOrderDoc();
      const tgtDoc = TestUtil.createTargetOrderDoc();

      const srcShipOrderField = srcDoc.fields[0];
      const srcChoice0 = new XmlSchemaField(srcShipOrderField, 'choice', false);
      srcChoice0.wrapperKind = 'choice';
      srcChoice0.fields = [new XmlSchemaField(srcChoice0, 'phone', false)];
      const srcChoice1 = new XmlSchemaField(srcShipOrderField, 'choice', false);
      srcChoice1.wrapperKind = 'choice';
      const srcEmailField = new XmlSchemaField(srcChoice1, 'email', false);
      srcChoice1.fields = [srcEmailField];
      srcShipOrderField.fields.push(srcChoice0, srcChoice1);

      const tgtShipOrderField = tgtDoc.fields[0];
      const tgtChoice0 = new XmlSchemaField(tgtShipOrderField, 'choice', false);
      tgtChoice0.wrapperKind = 'choice';
      tgtChoice0.fields = [new XmlSchemaField(tgtChoice0, 'phone', false)];
      const tgtChoice1 = new XmlSchemaField(tgtShipOrderField, 'choice', false);
      tgtChoice1.wrapperKind = 'choice';
      const tgtEmailField = new XmlSchemaField(tgtChoice1, 'email', false);
      tgtChoice1.fields = [tgtEmailField];
      tgtShipOrderField.fields.push(tgtChoice0, tgtChoice1);

      const result = DocumentService.getCompatibleField(tgtDoc, srcEmailField);

      expect(result?.name).toBe('email');
    });

    it('should find a compatible field inside a sequence wrapper nested in a choice compositor', () => {
      const srcDoc = TestUtil.createSourceOrderDoc();
      const tgtDoc = TestUtil.createTargetOrderDoc();

      const srcShipOrderField = srcDoc.fields[0];
      const srcChoice = new XmlSchemaField(srcShipOrderField, 'choice', false);
      srcChoice.wrapperKind = 'choice';
      const srcSeq = new XmlSchemaField(srcChoice, '__sequence__', false);
      srcSeq.wrapperKind = 'sequence';
      const srcKeyField = new XmlSchemaField(srcSeq, 'key', false);
      srcSeq.fields = [srcKeyField];
      srcChoice.fields = [srcSeq];
      srcShipOrderField.fields.push(srcChoice);

      const tgtShipOrderField = tgtDoc.fields[0];
      const tgtChoice = new XmlSchemaField(tgtShipOrderField, 'choice', false);
      tgtChoice.wrapperKind = 'choice';
      const tgtSeq = new XmlSchemaField(tgtChoice, '__sequence__', false);
      tgtSeq.wrapperKind = 'sequence';
      const tgtKeyField = new XmlSchemaField(tgtSeq, 'key', false);
      tgtSeq.fields = [tgtKeyField];
      tgtChoice.fields = [tgtSeq];
      tgtShipOrderField.fields.push(tgtChoice);

      const result = DocumentService.getCompatibleField(tgtDoc, srcKeyField);

      expect(result?.name).toBe('key');
    });

    it('should match sequence wrappers by positional index', () => {
      const srcDoc = TestUtil.createSourceOrderDoc();
      const tgtDoc = TestUtil.createTargetOrderDoc();

      const srcShipOrderField = srcDoc.fields[0];
      const srcChoice = new XmlSchemaField(srcShipOrderField, 'choice', false);
      srcChoice.wrapperKind = 'choice';
      const srcSeq0 = new XmlSchemaField(srcChoice, '__sequence__', false);
      srcSeq0.wrapperKind = 'sequence';
      srcSeq0.fields = [new XmlSchemaField(srcSeq0, 'alpha', false)];
      const srcSeq1 = new XmlSchemaField(srcChoice, '__sequence__', false);
      srcSeq1.wrapperKind = 'sequence';
      const srcBetaField = new XmlSchemaField(srcSeq1, 'beta', false);
      srcSeq1.fields = [srcBetaField];
      srcChoice.fields = [srcSeq0, srcSeq1];
      srcShipOrderField.fields.push(srcChoice);

      const tgtShipOrderField = tgtDoc.fields[0];
      const tgtChoice = new XmlSchemaField(tgtShipOrderField, 'choice', false);
      tgtChoice.wrapperKind = 'choice';
      const tgtSeq0 = new XmlSchemaField(tgtChoice, '__sequence__', false);
      tgtSeq0.wrapperKind = 'sequence';
      tgtSeq0.fields = [new XmlSchemaField(tgtSeq0, 'alpha', false)];
      const tgtSeq1 = new XmlSchemaField(tgtChoice, '__sequence__', false);
      tgtSeq1.wrapperKind = 'sequence';
      const tgtBetaField = new XmlSchemaField(tgtSeq1, 'beta', false);
      tgtSeq1.fields = [tgtBetaField];
      tgtChoice.fields = [tgtSeq0, tgtSeq1];
      tgtShipOrderField.fields.push(tgtChoice);

      const result = DocumentService.getCompatibleField(tgtDoc, srcBetaField);

      expect(result?.name).toBe('beta');
    });

    it('should return undefined when the source choice index has no corresponding choice in the target', () => {
      const srcDoc = TestUtil.createSourceOrderDoc();
      const tgtDoc = TestUtil.createTargetOrderDoc();

      const srcShipOrderField = srcDoc.fields[0];
      const srcChoice0 = new XmlSchemaField(srcShipOrderField, 'choice', false);
      srcChoice0.wrapperKind = 'choice';
      srcChoice0.fields = [new XmlSchemaField(srcChoice0, 'phone', false)];
      const srcChoice1 = new XmlSchemaField(srcShipOrderField, 'choice', false);
      srcChoice1.wrapperKind = 'choice';
      const srcEmailField = new XmlSchemaField(srcChoice1, 'email', false);
      srcChoice1.fields = [srcEmailField];
      srcShipOrderField.fields.push(srcChoice0, srcChoice1);

      const tgtShipOrderField = tgtDoc.fields[0];
      const tgtChoice0 = new XmlSchemaField(tgtShipOrderField, 'choice', false);
      tgtChoice0.wrapperKind = 'choice';
      const tgtEmailField = new XmlSchemaField(tgtChoice0, 'email', false);
      tgtChoice0.fields = [tgtEmailField];
      tgtShipOrderField.fields.push(tgtChoice0);

      const result = DocumentService.getCompatibleField(tgtDoc, srcEmailField);

      expect(result).toBeUndefined();
    });
  });

  describe('getFieldFromPathSegments()', () => {
    it('should find a field by its path segments', () => {
      const pathSegments = [new PathSegment('ShipOrder', false, 'kaoto'), new PathSegment('ShipTo')];
      const field = DocumentService.getFieldFromPathSegments(namespaces, sourceDoc, pathSegments);
      expect(field?.name).toBe('ShipTo');
    });

    it('should find a field nested directly inside a choice compositor', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      const emailField = new XmlSchemaField(choiceField, 'email', false);
      choiceField.fields = [emailField];
      shipOrderField.fields.push(choiceField);

      const pathSegments = [new PathSegment('ShipOrder', false, 'kaoto'), new PathSegment('email')];
      const result = DocumentService.getFieldFromPathSegments(namespaces, doc, pathSegments);

      expect(result?.name).toBe('email');
    });

    it('should find a field nested inside a nested choice compositor', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const outerChoice = new XmlSchemaField(shipOrderField, 'choice', false);
      outerChoice.wrapperKind = 'choice';
      const innerChoice = new XmlSchemaField(outerChoice, 'choice', false);
      innerChoice.wrapperKind = 'choice';
      const targetField = new XmlSchemaField(innerChoice, 'target', false);
      innerChoice.fields = [targetField];
      outerChoice.fields = [innerChoice];
      shipOrderField.fields.push(outerChoice);

      const pathSegments = [new PathSegment('ShipOrder', false, 'kaoto'), new PathSegment('target')];
      const result = DocumentService.getFieldFromPathSegments(namespaces, doc, pathSegments);

      expect(result?.name).toBe('target');
    });

    it('should find a field nested directly inside an abstract wrapper', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const abstractField = new XmlSchemaField(shipOrderField, 'AbstractAnimal', false);
      abstractField.wrapperKind = 'abstract';
      const catField = new XmlSchemaField(abstractField, 'Cat', false);
      abstractField.fields = [catField];
      shipOrderField.fields.push(abstractField);

      const pathSegments = [new PathSegment('ShipOrder', false, 'kaoto'), new PathSegment('Cat')];
      const result = DocumentService.getFieldFromPathSegments(namespaces, doc, pathSegments);

      expect(result?.name).toBe('Cat');
    });

    it('should find a field nested inside nested abstract wrappers', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const outerAbstract = new XmlSchemaField(shipOrderField, 'OuterAbstract', false);
      outerAbstract.wrapperKind = 'abstract';
      const innerAbstract = new XmlSchemaField(outerAbstract, 'InnerAbstract', false);
      innerAbstract.wrapperKind = 'abstract';
      const targetField = new XmlSchemaField(innerAbstract, 'target', false);
      innerAbstract.fields = [targetField];
      outerAbstract.fields = [innerAbstract];
      shipOrderField.fields.push(outerAbstract);

      const pathSegments = [new PathSegment('ShipOrder', false, 'kaoto'), new PathSegment('target')];
      const result = DocumentService.getFieldFromPathSegments(namespaces, doc, pathSegments);

      expect(result?.name).toBe('target');
    });

    it('should find a field inside an abstract wrapper nested in a choice compositor', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      const abstractField = new XmlSchemaField(choiceField, 'AbstractAnimal', false);
      abstractField.wrapperKind = 'abstract';
      const catField = new XmlSchemaField(abstractField, 'Cat', false);
      abstractField.fields = [catField];
      choiceField.fields = [abstractField];
      shipOrderField.fields.push(choiceField);

      const pathSegments = [new PathSegment('ShipOrder', false, 'kaoto'), new PathSegment('Cat')];
      const result = DocumentService.getFieldFromPathSegments(namespaces, doc, pathSegments);

      expect(result?.name).toBe('Cat');
    });

    it('should navigate through multiple levels of unresolved namedTypeFragmentRefs', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];

      const lazyField = new XmlSchemaField(shipOrderField, 'lazyField', false);
      const deepLazyChild = new XmlSchemaField(lazyField, 'deepLazyChild', false);
      const leafField = new XmlSchemaField(deepLazyChild, 'leafField', false);

      doc.namedTypeFragments['deepFragment'] = { namedTypeFragmentRefs: [], fields: [leafField] };
      deepLazyChild.namedTypeFragmentRefs.push('deepFragment');

      doc.namedTypeFragments['topFragment'] = { namedTypeFragmentRefs: [], fields: [deepLazyChild] };
      lazyField.namedTypeFragmentRefs.push('topFragment');

      shipOrderField.fields.push(lazyField);

      const pathSegments = [
        new PathSegment('ShipOrder', false, 'kaoto'),
        new PathSegment('lazyField'),
        new PathSegment('deepLazyChild'),
        new PathSegment('leafField'),
      ];
      const result = DocumentService.getFieldFromPathSegments(namespaces, doc, pathSegments);

      expect(result?.name).toBe('leafField');
    });
  });

  describe('hasChildren()', () => {
    it('should return false for attributes even with namedTypeFragmentRefs', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
                   <xs:complexType name="TestType">
                     <xs:attribute name="testAttr" type="xs:string" />
                   </xs:complexType>
                   <xs:element name="test" type="TestType" />
                 </xs:schema>`),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['test.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      const doc = result.document;
      expect(doc).toBeDefined();

      // Find an attribute field
      const findAttribute = (fields: IField[]): IField | null => {
        for (const field of fields) {
          if (field.isAttribute) return field;
          if (field.fields?.length > 0) {
            const found = findAttribute(field.fields);
            if (found) return found;
          }
        }
        return null;
      };

      const attributeField = findAttribute(doc?.fields || []);
      if (attributeField) {
        // Attributes should never have children, regardless of type references
        expect(DocumentService.hasChildren(attributeField)).toBeFalsy();
      }
    });

    it('should return true for elements with child fields', () => {
      // sourceDoc.fields[0] is ShipOrder element which has child fields
      expect(DocumentService.hasChildren(sourceDoc.fields[0])).toBeTruthy();
    });

    it('should return false for elements without children', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
                   <xs:element name="simpleElement" type="xs:string" />
                 </xs:schema>`),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['test.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      const doc = result.document;
      expect(doc).toBeDefined();

      if (doc && doc.fields.length > 0) {
        const simpleField = doc.fields[0];
        expect(DocumentService.hasChildren(simpleField)).toBeFalsy();
      }
    });
  });

  describe('hasElementChildren()', () => {
    it('should return false for attribute fields', () => {
      // OrderId is an attribute in ShipOrder
      const shipOrderField = sourceDoc.fields[0];
      const orderIdAttr = shipOrderField.fields.find((f) => f.isAttribute && f.name === 'OrderId');
      expect(orderIdAttr).toBeDefined();
      expect(DocumentService.hasElementChildren(orderIdAttr!)).toBeFalsy();
    });

    it('should return false for leaf element fields (no children)', () => {
      // OrderPerson is a leaf string element in ShipOrder
      const shipOrderField = sourceDoc.fields[0];
      const orderPersonField = shipOrderField.fields.find((f) => !f.isAttribute && f.name === 'OrderPerson');
      expect(orderPersonField).toBeDefined();
      expect(DocumentService.hasElementChildren(orderPersonField!)).toBeFalsy();
    });

    it('should return true for container element fields with element children', () => {
      // ShipTo has element children (Name, Address, City, Country)
      const shipOrderField = sourceDoc.fields[0];
      const shipToField = shipOrderField.fields.find((f) => !f.isAttribute && f.name === 'ShipTo');
      expect(shipToField).toBeDefined();
      expect(DocumentService.hasElementChildren(shipToField!)).toBeTruthy();
    });

    it('should return false for element fields with only attribute children (constructed)', () => {
      // Construct a field that has only attribute children using XmlSchemaField directly
      const shipOrderField = sourceDoc.fields[0];
      const containerField = new XmlSchemaField(shipOrderField, 'AttrOnlyContainer', false);
      const attrChild1 = new XmlSchemaField(containerField, 'id', true); // isAttribute = true
      const attrChild2 = new XmlSchemaField(containerField, 'name', true); // isAttribute = true
      containerField.fields = [attrChild1, attrChild2];
      expect(DocumentService.hasElementChildren(containerField)).toBeFalsy();
    });

    const findField = (fields: IField[], name: string): IField => {
      const field = fields.find((f) => ('key' in f ? f.key === name : f.name === name));
      if (!field) throw new Error(`Field '${name}' not found`);
      return field;
    };

    const expectUnresolved = (field: IField, ownFieldCount: number) => {
      expect(field.fields).toHaveLength(ownFieldCount);
      expect(field.namedTypeFragmentRefs).toHaveLength(1);
      expect(field.originalField).toBeUndefined();
    };

    it('should read attribute-only simpleContent named types without resolving them', () => {
      const doc = TestUtil.createExtensionSimpleDoc();
      const product = findField(doc.fields, 'Product');
      const nameField = findField(product.fields, 'name');
      const priceField = findField(product.fields, 'price');
      const totalFieldCount = doc.totalFieldCount;

      for (const field of [nameField, priceField]) {
        expectUnresolved(field, 0);
        expect(DocumentService.hasElementChildren(field)).toBe(false);
        expectUnresolved(field, 0);
      }
      expect(doc.totalFieldCount).toBe(totalFieldCount);

      for (const field of [nameField, priceField]) {
        DocumentUtilService.resolveTypeFragment(field);
        expect(field.namedTypeFragmentRefs).toHaveLength(0);
        expect(field.fields.length).toBeGreaterThan(0);
        expect(field.fields.every((child) => child.isAttribute)).toBe(true);
        expect(DocumentService.hasElementChildren(field)).toBe(false);
      }
      expect(DocumentService.hasElementChildren(product)).toBe(true);
    });

    it('should read nillable and plain named types beyond the parse frontier without resolving them', () => {
      const doc = TestUtil.createNamedTypesBeyondFrontierDoc();
      const details = findField(findField(doc.fields, 'Customer').fields, 'Details');
      const address = findField(details.fields, 'Address');
      const billingAddress = findField(details.fields, 'BillingAddress');
      const balance = findField(details.fields, 'Balance');
      const price = findField(details.fields, 'Price');

      const expectUnresolvedRows = () => {
        for (const nillable of [address, balance]) {
          expectUnresolved(nillable, 1);
          expect(nillable.fields[0].isAttribute).toBe(true);
        }
        for (const plain of [billingAddress, price]) {
          expectUnresolved(plain, 0);
        }
      };
      const expectAnswers = () => {
        expect(DocumentService.hasElementChildren(address)).toBe(true);
        expect(DocumentService.hasElementChildren(billingAddress)).toBe(true);
        expect(DocumentService.hasElementChildren(balance)).toBe(false);
        expect(DocumentService.hasElementChildren(price)).toBe(false);
      };
      const totalFieldCount = doc.totalFieldCount;

      expectUnresolvedRows();
      expectAnswers();
      expectUnresolvedRows();
      expect(doc.totalFieldCount).toBe(totalFieldCount);

      for (const field of [address, billingAddress, balance, price]) {
        DocumentUtilService.resolveTypeFragment(field);
        expect(field.namedTypeFragmentRefs).toHaveLength(0);
      }
      expectAnswers();
    });

    it('should count a type override to a type the schema does not define as having element children', () => {
      const doc = TestUtil.createNamedTypesBeyondFrontierDoc([
        {
          schemaPath: '/Customer/Details/Price',
          type: 'UnknownType',
          originalType: 'AmountType',
          variant: FieldOverrideVariant.FORCE,
        },
      ]);
      const price = findField(findField(findField(doc.fields, 'Customer').fields, 'Details').fields, 'Price');

      expect(price.typeQName?.getLocalPart()).toBe('UnknownType');
      expect(price.fields).toHaveLength(0);
      expect(price.namedTypeFragmentRefs).toHaveLength(1);
      expect(doc.namedTypeFragments[price.namedTypeFragmentRefs[0]]).toBeUndefined();
      expect(DocumentService.hasElementChildren(price)).toBe(true);
    });

    it('should decide JSON fields by their type, before and after resolving them', () => {
      const doc = TestUtil.createFieldsBeyondFrontierJsonDoc();
      const root = doc.fields[0];
      const details = findField(root.fields, 'details');
      const metadata = findField(details.fields, 'metadata');
      const tags = findField(details.fields, 'tags');
      const code = findField(details.fields, 'code');
      const address = findField(details.fields, 'address');
      const note = findField(details.fields, 'note');
      const nameField = findField(details.fields, 'name');

      expect(metadata.type).toBe(Types.Container);
      expect(metadata.fields).toHaveLength(0);
      expect(metadata.namedTypeFragmentRefs).toHaveLength(0);
      expect(tags.type).toBe(Types.Array);
      expect(tags.fields).toHaveLength(0);
      expect(code.type).toBe(Types.String);
      expect(code.namedTypeFragmentRefs).toHaveLength(1);
      expect(address.type).toBe(Types.Container);
      expect(address.namedTypeFragmentRefs).toHaveLength(1);
      expect(note.type).toBe(Types.AnyType);

      for (const field of [root, details, metadata, tags, address]) {
        expect(DocumentService.hasElementChildren(field)).toBe(true);
      }
      for (const field of [code, note, nameField]) {
        expect(DocumentService.hasElementChildren(field)).toBe(false);
      }
      DocumentUtilService.resolveTypeFragment(code);
      expect(code.namedTypeFragmentRefs).toHaveLength(0);
      expect(DocumentService.hasElementChildren(code)).toBe(false);
    });
  });

  describe('isCopyOfSupported()', () => {
    it.each([
      [DocumentDefinitionType.XML_SCHEMA, true],
      [DocumentDefinitionType.Primitive, false],
      [DocumentDefinitionType.JSON_SCHEMA, false],
    ])('should answer %s with %s', (definitionType, expected) => {
      expect(DocumentService.isCopyOfSupported(definitionType)).toBe(expected);
    });
  });

  describe('isCollectionField()', () => {
    it('should identify collection fields by maxOccurs', () => {
      expect(DocumentService.isCollectionField(sourceDoc.fields[0])).toBeFalsy();
      expect(DocumentService.isCollectionField(targetDoc.fields[0])).toBeFalsy();
      expect(DocumentService.isCollectionField(sourceDoc.fields[0].fields[0])).toBeFalsy();
      expect(DocumentService.isCollectionField(targetDoc.fields[0].fields[0])).toBeFalsy();
      expect(DocumentService.isCollectionField(sourceDoc.fields[0].fields[1])).toBeFalsy();
      expect(DocumentService.isCollectionField(targetDoc.fields[0].fields[1])).toBeFalsy();
      expect(DocumentService.isCollectionField(sourceDoc.fields[0].fields[2])).toBeFalsy();
      expect(DocumentService.isCollectionField(targetDoc.fields[0].fields[2])).toBeFalsy();
      expect(DocumentService.isCollectionField(sourceDoc.fields[0].fields[3])).toBeTruthy();
      expect(DocumentService.isCollectionField(targetDoc.fields[0].fields[3])).toBeTruthy();
    });

    it('should identify members of collection choice as collection fields', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getTestDocumentXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'TestDocument',
        ['TestDocument.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      const doc = result.document!;
      const testDocument = doc.fields[0];
      expect(testDocument.name).toBe('TestDocument');

      const collectionChoiceElement = testDocument.fields.find((f) => f.name === 'CollectionChoiceElement');
      expect(collectionChoiceElement).toBeDefined();

      const choiceWrapper = collectionChoiceElement!.fields[0];
      expect(choiceWrapper.wrapperKind).toBe('choice');
      expect(choiceWrapper.maxOccurs).toBe('unbounded');
      expect(DocumentService.isCollectionField(choiceWrapper)).toBeTruthy();

      const emailField = choiceWrapper.fields.find((f) => f.name === 'Email');
      const phoneField = choiceWrapper.fields.find((f) => f.name === 'Phone');
      const faxField = choiceWrapper.fields.find((f) => f.name === 'Fax');

      expect(emailField).toBeDefined();
      expect(phoneField).toBeDefined();
      expect(faxField).toBeDefined();

      expect(emailField!.maxOccurs).toBe(1);
      expect(DocumentService.isCollectionField(emailField!)).toBeTruthy();
      expect(DocumentService.isCollectionField(phoneField!)).toBeTruthy();
      expect(DocumentService.isCollectionField(faxField!)).toBeTruthy();

      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(emailField!)).toBeTruthy();
      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(phoneField!)).toBeTruthy();
      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(faxField!)).toBeTruthy();
    });

    it('should not treat members of non-collection choice as collection fields', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getTestDocumentXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'TestDocument',
        ['TestDocument.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      const doc = result.document!;
      const testDocument = doc.fields[0];

      const choiceElement = testDocument.fields.find((f) => f.name === 'ChoiceElement');
      expect(choiceElement).toBeDefined();

      const choiceWrapper = choiceElement!.fields[0];
      expect(choiceWrapper.wrapperKind).toBe('choice');
      expect(choiceWrapper.maxOccurs).toBe(1);
      expect(DocumentService.isCollectionField(choiceWrapper)).toBeFalsy();

      const choice1Field = choiceWrapper.fields.find((f) => f.name === 'Choice1');
      const choice2Field = choiceWrapper.fields.find((f) => f.name === 'Choice2');

      expect(choice1Field).toBeDefined();
      expect(choice2Field).toBeDefined();

      expect(DocumentService.isCollectionField(choice1Field!)).toBeFalsy();
      expect(DocumentService.isCollectionField(choice2Field!)).toBeFalsy();
    });
  });

  describe('isFieldInsideCollectionChoiceWrapper()', () => {
    it('should return true for fields inside collection choice wrapper', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getTestDocumentXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'TestDocument',
        ['TestDocument.xsd'],
      );

      const doc = result.document!;
      const testDocument = doc.fields[0];
      const collectionChoiceElement = testDocument.fields.find((f) => f.name === 'CollectionChoiceElement')!;
      const choiceWrapper = collectionChoiceElement.fields[0];
      const emailField = choiceWrapper.fields.find((f) => f.name === 'Email')!;

      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(emailField)).toBeTruthy();
    });

    it('should return false for fields inside non-collection choice wrapper', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getTestDocumentXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'TestDocument',
        ['TestDocument.xsd'],
      );

      const doc = result.document!;
      const testDocument = doc.fields[0];
      const choiceElement = testDocument.fields.find((f) => f.name === 'ChoiceElement')!;
      const choiceWrapper = choiceElement.fields[0];
      const choice1Field = choiceWrapper.fields.find((f) => f.name === 'Choice1')!;

      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(choice1Field)).toBeFalsy();
    });

    it('should return false for fields not inside any choice wrapper', () => {
      const regularField = sourceDoc.fields[0].fields[0];
      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(regularField)).toBeFalsy();
    });

    it('should return true for children of an xs:sequence branch inside a collection choice', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getTestDocumentXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'TestDocument',
        ['TestDocument.xsd'],
      );

      const doc = result.document!;
      const testDocument = doc.fields[0];
      const element = testDocument.fields.find((f) => f.name === 'CollectionSequenceInChoiceElement')!;
      const choiceWrapper = element.fields[0];
      expect(choiceWrapper.wrapperKind).toBe('choice');
      expect(choiceWrapper.maxOccurs).toBe('unbounded');

      const sequenceBranch = choiceWrapper.fields.find((f) => f.wrapperKind === 'sequence')!;
      const seqKey = sequenceBranch.fields.find((f) => f.name === 'seqKey')!;
      const seqValue = sequenceBranch.fields.find((f) => f.name === 'seqValue')!;

      // The sequence's own maxOccurs is 1, but the enclosing choice repeats — so its children,
      // reached through the transparent sequence compositor, must inherit collection semantics.
      expect(seqKey.maxOccurs).toBe(1);
      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(seqKey)).toBeTruthy();
      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(seqValue)).toBeTruthy();
      expect(DocumentService.isCollectionField(seqKey)).toBeTruthy();
      expect(DocumentService.isCollectionField(seqValue)).toBeTruthy();
      // The plain sibling branch (direct choice member) still inherits, as before.
      const plainValue = choiceWrapper.fields.find((f) => f.name === 'plainValue')!;
      expect(DocumentService.isCollectionField(plainValue)).toBeTruthy();
    });

    it('should return true for a child of a repeating xs:sequence (no choice involved)', () => {
      const seq = { wrapperKind: 'sequence', maxOccurs: 'unbounded', parent: {} as IParentType } as IField;
      const child = { maxOccurs: 1, parent: seq } as IField;
      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(child)).toBeTruthy();
    });

    it('should return false for a child of a real repeating element (opaque, not a compositor)', () => {
      // element(unbounded) > child: the child is a scalar inside a repeating element, not itself a
      // collection — that repeat is handled at the element's own mapping level.
      const element = { maxOccurs: 'unbounded', parent: {} as IParentType } as IField;
      const child = { maxOccurs: 1, parent: element } as IField;
      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(child)).toBeFalsy();
    });

    it('should return false for a child of a non-repeating sequence not inside a repeating compositor', () => {
      const seq = { wrapperKind: 'sequence', maxOccurs: 1, parent: {} as IParentType } as IField;
      const child = { maxOccurs: 1, parent: seq } as IField;
      expect(DocumentService.isFieldInsideCollectionChoiceWrapper(child)).toBeFalsy();
    });
  });

  describe('getEnclosingCollectionCompositor()', () => {
    it('should return the repeating choice reached through a transparent sequence', () => {
      const choice = { wrapperKind: 'choice', maxOccurs: 'unbounded', parent: {} as IParentType } as IField;
      const seq = { wrapperKind: 'sequence', maxOccurs: 1, parent: choice } as IField;
      const child = { maxOccurs: 1, parent: seq } as IField;
      expect(DocumentService.getEnclosingCollectionCompositor(child)).toBe(choice);
    });

    it('should return the nearest repeating compositor (the sequence) when it repeats itself', () => {
      const choice = { wrapperKind: 'choice', maxOccurs: 1, parent: {} as IParentType } as IField;
      const seq = { wrapperKind: 'sequence', maxOccurs: 'unbounded', parent: choice } as IField;
      const child = { maxOccurs: 1, parent: seq } as IField;
      expect(DocumentService.getEnclosingCollectionCompositor(child)).toBe(seq);
    });

    it('should return undefined when no enclosing compositor repeats', () => {
      const seq = { wrapperKind: 'sequence', maxOccurs: 1, parent: {} as IParentType } as IField;
      const child = { maxOccurs: 1, parent: seq } as IField;
      expect(DocumentService.getEnclosingCollectionCompositor(child)).toBeUndefined();
    });

    it('should return undefined when the parent is a real (opaque) element', () => {
      const element = { maxOccurs: 'unbounded', parent: {} as IParentType } as IField;
      const child = { maxOccurs: 1, parent: element } as IField;
      expect(DocumentService.getEnclosingCollectionCompositor(child)).toBeUndefined();
    });
  });

  describe('getCardinality()', () => {
    const abstractDoc = () =>
      parseXsdDocument(DocumentType.TARGET_BODY, 'ChoiceRepeatingAbstract.xsd', getChoiceRepeatingAbstractXsd());
    const optionalWrapperDoc = () =>
      parseXsdDocument(DocumentType.TARGET_BODY, 'OptionalWrapperMembers.xsd', getOptionalWrapperMembersXsd());
    const cardinality = (
      ownMin: number,
      ownMax: MaxOccursType,
      effMin: number,
      effMax: MaxOccursType,
      targetMin: number,
    ) => new FieldCardinality(new Occurrence(ownMin, ownMax), new Occurrence(effMin, effMax), targetMin);

    it.each<[string, string[], FieldCardinality]>([
      ['a repeating choice', ['BoundedChoice', '__choice__'], cardinality(1, 3, 1, 3, 1)],
      ['a bounded member of a repeating choice', ['BoundedChoice', 'Bounded'], cardinality(1, 5, 0, 15, 1)],
      ['a member of a sequence in a repeating choice', ['NestedRepeat', 'A'], cardinality(1, 1, 0, 'unbounded', 1)],
      [
        'an optional member of a required choice',
        ['OptionalMemberInRequiredChoice', 'Optional'],
        cardinality(0, 1, 0, 'unbounded', 0),
      ],
      [
        'a required member of an optional choice',
        ['RequiredMemberInOptionalChoice', 'Required'],
        cardinality(1, 1, 0, 'unbounded', 0),
      ],
      [
        'a sequence child in a repeating choice',
        ['SequenceInRepeatingChoice', 'Key'],
        cardinality(1, 1, 0, 'unbounded', 1),
      ],
      ['a sequence child in a single choice', ['SequenceInSingleChoice', 'Key'], cardinality(1, 1, 0, 1, 1)],
      [
        'the only alternative of a choice',
        ['AbstractInChoice', 'Animal'],
        cardinality(1, 'unbounded', 1, 'unbounded', 1),
      ],
      [
        'a member of a repeating abstract wrapper',
        ['AbstractInChoice', 'Cat'],
        cardinality(1, 'unbounded', 0, 'unbounded', 1),
      ],
      [
        'a member of an abstract wrapper in a repeating sequence',
        ['AbstractInSequenceInChoice', 'Dog'],
        cardinality(1, 1, 0, 'unbounded', 1),
      ],
      ['a member under a bounded reference to the head', ['BoundedAbstract', 'Dog'], cardinality(1, 3, 0, 3, 1)],
      ['the single member of a substitution group', ['SingleMemberAbstract', 'Tree'], cardinality(1, 1, 1, 2, 1)],
      [
        'a bounded child of a bounded sequence in a bounded choice',
        ['RequiredSingleChoice', 'Twice'],
        cardinality(2, 2, 4, 12, 4),
      ],
      ['the only alternative of a repeating choice', ['RepeatingSingleChoice', 'Once'], cardinality(1, 1, 1, 3, 1)],
      ['a member under an optional reference to the head', ['OptionalAbstract', 'Dog'], cardinality(0, 1, 0, 1, 0)],
      [
        'the only alternative of an optional choice',
        ['OptionalSingleChoice', 'Lone'],
        cardinality(1, 'unbounded', 0, 'unbounded', 0),
      ],
    ])('should resolve %s', (_description, [containerName, fieldName], expected) => {
      const field = findField(findField(abstractDoc(), containerName), fieldName);
      expect(DocumentService.getCardinality(field)).toEqual(expected);
    });

    it.each<[string, string[], FieldCardinality]>([
      [
        'a required member of a non-repeating optional choice with two alternatives',
        ['OptionalChoice', 'Required'],
        cardinality(1, 1, 0, 1, 0),
      ],
      ['the other member of a non-repeating optional choice', ['OptionalChoice', 'Other'], cardinality(1, 1, 0, 1, 0)],
      [
        'a required member of a sequence alternative with its own minOccurs of 0',
        ['OptionalSequence', 'A'],
        cardinality(1, 1, 0, 1, 0),
      ],
      [
        'the only alternative of an optional choice, whose bound is on the wrapper',
        ['OptionalOnlyChoice', 'Only'],
        cardinality(1, 1, 0, 1, 0),
      ],
      ['the only alternative of a required choice', ['SingleAlternativeChoice', 'Only'], cardinality(1, 1, 1, 1, 1)],
      [
        'a member of a required substitution group with two members, counted against a required reference',
        ['RequiredAbstract', 'Apple'],
        cardinality(1, 1, 0, 1, 1),
      ],
      [
        'the single member of a substitution group under an optional reference',
        ['OptionalOneMemberAbstract', 'Carrot'],
        cardinality(0, 1, 0, 1, 0),
      ],
    ])(
      'should resolve %s of the optional wrapper members stub',
      (_description, [containerName, fieldName], expected) => {
        const field = findField(findField(optionalWrapperDoc(), containerName), fieldName);
        expect(DocumentService.getCardinality(field)).toEqual(expected);
      },
    );

    it('should resolve a repeating member of a non-repeating choice with two alternatives', () => {
      const doc = parseXsdDocument(
        DocumentType.TARGET_BODY,
        'ChoiceRepeatingMember.xsd',
        getChoiceRepeatingMemberXsd(),
      );
      expect(DocumentService.getCardinality(findField(doc, 'Item'))).toEqual(
        cardinality(1, 'unbounded', 0, 'unbounded', 1),
      );
    });

    it('should see a repeating abstract wrapper that the schema-level compositor walk stops at', () => {
      const container = findField(abstractDoc(), 'AbstractInChoice');
      const animal = findField(container, 'Animal');
      const cat = findField(animal, 'Cat');
      expect(DocumentService.getEnclosingCollectionCompositor(cat)).toBeUndefined();
      expect(DocumentService.isCollectionField(cat)).toBe(false);
      expect(DocumentService.getCardinality(cat).isRepeating).toBe(true);
    });

    it('should multiply the bounds where the compositor walk returns the nearest repeating sequence', () => {
      const container = findField(abstractDoc(), 'NestedRepeat');
      const choice = findField(container, '__choice__');
      const sequence = findField(choice, '__sequence__');
      expect(sequence.maxOccurs).toBe(3);
      expect(DocumentService.getEnclosingCollectionCompositor(findField(sequence, 'A'))).toBe(sequence);
      expect(DocumentService.getCardinality(findField(sequence, 'A')).effective.maxOccurs).toBe('unbounded');
    });

    it('should stop at a real element even when it repeats', () => {
      const shipOrder = TestUtil.createTargetOrderDoc();
      const item = findField(shipOrder, 'Item');
      const title = findField(item, 'Title');
      expect(item.maxOccurs).toBe('unbounded');
      expect(DocumentService.getCardinality(title)).toEqual(cardinality(1, 1, 1, 1, 1));
    });

    it('should use the own occurrence for both values when there is no wrapper parent', () => {
      const shipOrder = TestUtil.createTargetOrderDoc();
      const result = DocumentService.getCardinality(findField(shipOrder, 'Item'));
      expect(result.effective).toBe(result.own);
      expect(result.isRepeating).toBe(true);
    });

    it('should end the walk at a field without a parent', () => {
      const orphan = { minOccurs: 0, maxOccurs: 1 } as IField;
      expect(DocumentService.getCardinality(orphan)).toEqual(cardinality(0, 1, 0, 1, 0));
    });

    it('should end the walk at a primitive document, which is its own parent', () => {
      const primitive = new PrimitiveDocument(
        new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
      );
      expect(DocumentService.getCardinality(primitive).isRepeating).toBe(false);
    });
  });

  describe('createDocument() error handling', () => {
    it('should handle API errors gracefully', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockRejectedValue(new Error('Network error')),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['test.xsd'],
      );

      expect(result.validationStatus).toBe('error');
      expect(result.errors![0].message).toContain("There's no top level Element in the schema");
      expect(result.document).toBeUndefined();
      expect(result.documentDefinition).toBeDefined();
    });

    it('should handle malformed JSON for JSON schema', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue('{invalid json'),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.JSON_SCHEMA,
        'test',
        ['test.json'],
      );

      expect(result.validationStatus).toBe('error');
      expect(result.errors!.length).toBeGreaterThan(0);
      expect(result.document).toBeUndefined();
      expect(result.documentDefinition).toBeUndefined();
    });

    it('should handle invalid XML content that looks valid initially', async () => {
      // Mock XML that passes initial validation but fails during processing
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
                   <xs:element name="test" type="xs:invalid-type" />
                 </xs:schema>`),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['test.xsd'],
      );

      // Should handle gracefully even if schema has issues
      expect(result.validationStatus).toBeDefined();
      expect(['success', 'error']).toContain(result.validationStatus);
    });
  });

  describe('createInitialDocuments()', () => {
    const namespaceMap = { ns0: 'io.kaoto.datamapper.poc.test', xs: NS_XML_SCHEMA };
    const xsd = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
           xmlns:tns="io.kaoto.datamapper.poc.test"
           targetNamespace="io.kaoto.datamapper.poc.test"
           elementFormDefault="qualified">
  <xs:element name="Root">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="email" type="xs:string"/>
      </xs:sequence>
    </xs:complexType>
  </xs:element>
</xs:schema>`;

    const definitionWith = (documentType: DocumentType, schemaPath: string) => {
      const definition = new DocumentDefinition(documentType, DocumentDefinitionType.XML_SCHEMA, BODY_DOCUMENT_ID, {
        'root.xsd': xsd,
      });
      definition.fieldTypeOverrides = [
        { schemaPath, type: 'xs:int', originalType: 'xs:string', variant: FieldOverrideVariant.FORCE },
      ];
      return definition;
    };

    it('carries the warnings of every document it builds', () => {
      // Without this the per-document result is discarded along with its warnings, which is why
      // the load path used to drop persisted overrides in silence.
      const initModel = new DocumentInitializationModel(
        { param: definitionWith(DocumentType.PARAM, '/ns0:Root/ns0:gone-from-parameter') },
        definitionWith(DocumentType.SOURCE_BODY, '/ns0:Root/ns0:gone-from-source'),
        definitionWith(DocumentType.TARGET_BODY, '/ns0:Root/ns0:gone-from-target'),
      );

      const documents = DocumentService.createInitialDocuments(initModel, namespaceMap);

      const text = documents!.warnings.map((warning) => warning.message).join('\n');
      expect(documents!.warnings).toHaveLength(3);
      expect(text).toContain('gone-from-source');
      expect(text).toContain('gone-from-parameter');
      expect(text).toContain('gone-from-target');
    });

    it('records which document each warning belongs to', () => {
      // Source and target built from one schema word their warnings identically: the owner is the
      // only thing that tells the user where the configuration has to be reapplied.
      const initModel = new DocumentInitializationModel(
        { param: definitionWith(DocumentType.PARAM, '/ns0:Root/ns0:gone') },
        definitionWith(DocumentType.SOURCE_BODY, '/ns0:Root/ns0:gone'),
        definitionWith(DocumentType.TARGET_BODY, '/ns0:Root/ns0:gone'),
      );

      const documents = DocumentService.createInitialDocuments(initModel, namespaceMap);

      expect(documents!.warnings.map(({ documentType, documentId }) => ({ documentType, documentId }))).toEqual([
        { documentType: DocumentType.SOURCE_BODY, documentId: BODY_DOCUMENT_ID },
        { documentType: DocumentType.PARAM, documentId: 'param' },
        { documentType: DocumentType.TARGET_BODY, documentId: BODY_DOCUMENT_ID },
      ]);
      expect(new Set(documents!.warnings.map((warning) => warning.message)).size).toBe(1);
    });

    it('reports no warnings when every override was restored', () => {
      const initModel = new DocumentInitializationModel(
        {},
        definitionWith(DocumentType.SOURCE_BODY, '/ns0:Root/ns0:email'),
        definitionWith(DocumentType.TARGET_BODY, '/ns0:Root/ns0:email'),
      );

      const documents = DocumentService.createInitialDocuments(initModel, namespaceMap);

      expect(documents!.warnings).toEqual([]);
    });
  });

  describe('createDocument() with multiple files', () => {
    it('should handle multiple schema files', async () => {
      const mockApi = {
        getResourceContent: vi
          .fn()
          .mockResolvedValueOnce(
            `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="http://example.com/ns1" xmlns:tns="http://example.com/ns1">
                     <xs:element name="test1" type="xs:string" />
                     <xs:complexType name="CustomType1">
                       <xs:sequence>
                         <xs:element name="field1" type="xs:string" />
                       </xs:sequence>
                     </xs:complexType>
                   </xs:schema>`,
          )
          .mockResolvedValueOnce(
            `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="http://example.com/ns2" xmlns:tns="http://example.com/ns2">
                     <xs:element name="test2" type="xs:string" />
                     <xs:complexType name="CustomType2">
                       <xs:sequence>
                         <xs:element name="field2" type="xs:string" />
                       </xs:sequence>
                     </xs:complexType>
                   </xs:schema>`,
          ),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['test1.xsd', 'test2.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      expect(result.document).toBeDefined();
      expect(result.documentDefinition).toBeDefined();
      expect(mockApi.getResourceContent).toHaveBeenCalledTimes(2);
    });
  });

  describe('getRootElementQName()', () => {
    it('should return null for non-XML schema documents', () => {
      const primitiveDoc = new PrimitiveDocument(
        new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, 'test'),
      );
      const qName = DocumentService.getRootElementQName(primitiveDoc);
      expect(qName).toBeNull();
    });

    it('should return null for undefined document', () => {
      const qName = DocumentService.getRootElementQName();
      expect(qName).toBeNull();
    });

    it('should return QName for XML schema document', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getMultipleElementsXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['MultipleElements.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      const qName = DocumentService.getRootElementQName(result.document);
      expect(qName).toBeDefined();
      expect(qName?.getLocalPart()).toBe('Order'); // Default to first element
      expect(qName?.getNamespaceURI()).toBe('io.kaoto.datamapper.test.multiple');
    });
  });

  describe('updateRootElement()', () => {
    it('should return original document for non-XML schema documents', () => {
      const primitiveDoc = new PrimitiveDocument(
        new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, 'test'),
      );
      const rootElementOption: RootElementOption = {
        name: 'Test',
        namespaceUri: 'http://test.com',
      };

      const updatedDoc = DocumentService.updateRootElement(primitiveDoc, rootElementOption);
      expect(updatedDoc).toBe(primitiveDoc);
    });

    it('should create new document with different root element for XML schema documents', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getMultipleElementsXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['MultipleElements.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      const originalDocument = result.document as XmlSchemaDocument;

      // Verify original document has Order as root element
      const originalQName = DocumentService.getRootElementQName(originalDocument);
      expect(originalQName?.getLocalPart()).toBe('Order');

      // Update to Invoice root element
      const invoiceOption: RootElementOption = {
        name: 'Invoice',
        namespaceUri: 'io.kaoto.datamapper.test.multiple',
      };

      const updatedDocument = DocumentService.updateRootElement(originalDocument, invoiceOption);
      expect(updatedDocument).not.toBe(originalDocument); // Should be a new instance
      expect(updatedDocument instanceof XmlSchemaDocument).toBeTruthy();

      // Verify updated document has Invoice as root element
      const updatedQName = DocumentService.getRootElementQName(updatedDocument);
      expect(updatedQName?.getLocalPart()).toBe('Invoice');
      expect(updatedQName?.getNamespaceURI()).toBe('io.kaoto.datamapper.test.multiple');
    });

    it('should clear fieldTypeOverrides and choiceSelections from the definition when root element changes', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getMultipleElementsXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['MultipleElements.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      const originalDocument = result.document as XmlSchemaDocument;

      originalDocument.definition.fieldTypeOverrides = [
        {
          schemaPath: '/old:Order/field',
          type: 'xs:int',
          originalType: 'xs:string',
          variant: FieldOverrideVariant.SAFE,
        },
      ];
      originalDocument.definition.choiceSelections = [{ schemaPath: '/old:Order/{choice:0}', selectedMemberIndex: 1 }];
      const substitution: IFieldSubstitution = {
        schemaPath: '/old:Order/field',
        name: 'ns0:Sub',
        originalName: 'ns0:Field',
      };
      originalDocument.definition.fieldSubstitutions = [substitution];

      const invoiceOption: RootElementOption = {
        name: 'Invoice',
        namespaceUri: 'io.kaoto.datamapper.test.multiple',
      };

      const updatedDocument = DocumentService.updateRootElement(originalDocument, invoiceOption);

      expect(updatedDocument.definition.fieldTypeOverrides).toEqual([]);
      expect(updatedDocument.definition.choiceSelections).toEqual([]);
      expect(updatedDocument.definition.fieldSubstitutions).toEqual([]);
    });
  });

  describe('createPrimitiveDocument() edge cases', () => {
    it('should handle different document types correctly', () => {
      const sourceResult = DocumentService.createPrimitiveDocument(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.Primitive,
        'sourceTest',
      );
      expect(sourceResult.document?.documentId).toBe('sourceTest');

      const targetResult = DocumentService.createPrimitiveDocument(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.Primitive,
        'targetTest',
      );
      expect(targetResult.document?.documentId).toBe('targetTest');

      const paramResult = DocumentService.createPrimitiveDocument(
        DocumentType.PARAM,
        DocumentDefinitionType.Primitive,
        'paramTest',
      );
      expect(paramResult.document?.documentId).toBe('paramTest');
    });

    it('should create proper DocumentDefinition for primitives', () => {
      const result = DocumentService.createPrimitiveDocument(
        DocumentType.PARAM,
        DocumentDefinitionType.Primitive,
        'testParam',
      );

      expect(result.documentDefinition?.documentType).toBe(DocumentType.PARAM);
      expect(result.documentDefinition?.definitionType).toBe(DocumentDefinitionType.Primitive);
      expect(result.documentDefinition?.name).toBe('testParam');
      expect(result.documentDefinition?.definitionFiles).toEqual({});
    });
  });

  describe('renameDocument()', () => {
    const testFieldPath = (parent: IParentType, parentPathSegment: string) => {
      for (const field of parent.fields) {
        expect(field.path.documentId).toBe(parentPathSegment);
        if (field.fields && field.fields.length > 0) {
          testFieldPath(field, parentPathSegment);
        }
      }
    };

    it('should rename a primitive document', () => {
      const primitiveDoc = new PrimitiveDocument(
        new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, 'test'),
      );

      DocumentService.renameDocument(primitiveDoc, 'renamedTest');
      expect(primitiveDoc).toBeDefined();
      expect(primitiveDoc.documentId).toBe('renamedTest');
      expect(primitiveDoc.name).toBe('renamedTest');
      expect(primitiveDoc.displayName).toBe('renamedTest');
      expect(primitiveDoc.path.documentId).toBe('renamedTest');
    });

    it('should rename a XML document', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getMultipleElementsXsd()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.PARAM,
        DocumentDefinitionType.XML_SCHEMA,
        'test',
        ['MultipleElements.xsd'],
      );

      expect(result.validationStatus).toBe('success');
      const originalDocument = result.document as XmlSchemaDocument;

      DocumentService.renameDocument(originalDocument, 'renamedTest');
      expect(originalDocument).toBeDefined();
      expect(originalDocument.documentId).toBe('renamedTest');
      expect(originalDocument.name).toBe('renamedTest');
      expect(originalDocument.path.documentId).toBe('renamedTest');

      testFieldPath(originalDocument, 'renamedTest');
    });

    it('should rename a JSON document', async () => {
      const mockApi = {
        getResourceContent: vi.fn().mockResolvedValue(getCartJsonSchema()),
      };

      const result = await DocumentService.createDocument(
        mockApi as unknown as IMetadataApi,
        DocumentType.PARAM,
        DocumentDefinitionType.JSON_SCHEMA,
        'test',
        ['Cart.schema.json'],
      );

      expect(result.validationStatus).toBe('success');
      const originalDocument = result.document as JsonSchemaDocument;

      DocumentService.renameDocument(originalDocument, 'renamedTest');
      expect(originalDocument).toBeDefined();
      expect(originalDocument.documentId).toBe('renamedTest');
      expect(originalDocument.name).toBe('renamedTest');
      expect(originalDocument.path.documentId).toBe('renamedTest');

      testFieldPath(originalDocument, 'renamedTest');
    });
  });

  describe('removeSchemaFile()', () => {
    it('should delegate to XmlSchemaDocumentService for XML schemas', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        {
          'test.xsd': `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="test" type="xs:string" />
</xs:schema>`,
        },
      );

      const result = DocumentService.removeSchemaFile(definition, 'test.xsd');
      expect(result.validationStatus).toBe('error');
      expect(result.errors).toBeDefined();
    });

    it('should delegate to JsonSchemaDocumentService for JSON schemas', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.JSON_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'test.json': '{"type": "object"}' },
      );

      const result = DocumentService.removeSchemaFile(definition, 'test.json');
      expect(result.validationStatus).toBe('error');
      expect(result.errors).toBeDefined();
    });

    it('should return error for unsupported definition types', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.Primitive,
        BODY_DOCUMENT_ID,
      );

      const result = DocumentService.removeSchemaFile(definition, 'test.txt');
      expect(result.validationStatus).toBe('error');
      expect(result.errors).toBeDefined();
    });
  });

  describe('resolveSourceDocument()', () => {
    it('should return body document when no documentReferenceName', () => {
      const bodyDoc = TestUtil.createSourceOrderDoc();
      const paramMap = new Map<string, PrimitiveDocument>();
      const absolutePath = new PathExpression();

      const result = DocumentService.resolveSourceDocument(absolutePath, {}, bodyDoc, paramMap);
      expect(result).toBe(bodyDoc);
    });

    it('should return matching parameter document by reference name', () => {
      const bodyDoc = TestUtil.createSourceOrderDoc();
      const paramDoc = DocumentService.createPrimitiveDocument(
        DocumentType.PARAM,
        DocumentDefinitionType.Primitive,
        'myParam',
      ).document!;
      const paramMap = new Map<string, PrimitiveDocument>([['myParam', paramDoc as PrimitiveDocument]]);
      const absolutePath = new PathExpression();
      absolutePath.documentReferenceName = 'myParam';

      const result = DocumentService.resolveSourceDocument(absolutePath, {}, bodyDoc, paramMap);
      expect(result).toBe(paramDoc);
    });

    it('should return undefined when documentReferenceName does not match any parameter', () => {
      const bodyDoc = TestUtil.createSourceOrderDoc();
      const paramMap = new Map<string, PrimitiveDocument>();
      const absolutePath = new PathExpression();
      absolutePath.documentReferenceName = 'nonExistent';

      const result = DocumentService.resolveSourceDocument(absolutePath, {}, bodyDoc, paramMap);
      expect(result).toBeUndefined();
    });
  });

  describe('collectDescendantFields()', () => {
    it('should collect non-Container leaf fields', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const result = DocumentService.collectDescendantFields(shipOrderField, 1);
      expect(result.length).toBeGreaterThan(0);
      for (const field of result) {
        expect(field.type).not.toBe(Types.Container);
      }
    });

    it('should respect maxDepth limit', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shallow = DocumentService.collectDescendantFields(doc, 1);
      const deep = DocumentService.collectDescendantFields(doc, 5);
      expect(deep.length).toBeGreaterThanOrEqual(shallow.length);
    });

    it('should return empty array when maxDepth is 0', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const result = DocumentService.collectDescendantFields(doc, 0);
      expect(result).toEqual([]);
    });

    it('should traverse through wrapper fields without incrementing depth', () => {
      const doc = TestUtil.createSourceOrderDoc();
      const shipOrderField = doc.fields[0];
      const choiceField = new XmlSchemaField(shipOrderField, 'choice', false);
      choiceField.wrapperKind = 'choice';
      const leafField = new XmlSchemaField(choiceField, 'leaf', false);
      leafField.type = Types.String;
      choiceField.fields = [leafField];
      shipOrderField.fields.push(choiceField);

      const result = DocumentService.collectDescendantFields(shipOrderField, 2);
      expect(result).toContain(leafField);
    });
  });
});
