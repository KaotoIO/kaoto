import { DocumentDefinition, DocumentDefinitionType, DocumentType } from '../../models/datamapper/document';
import { FieldItem, MappingTree } from '../../models/datamapper/mapping';
import { IFieldSubstituteInfo, Types } from '../../models/datamapper/types';
import { getChoiceWithNamedTypesXsd, getFieldSubstitutionXsd } from '../../stubs/datamapper/data-mapper';
import { XmlSchemaCollection } from '../../xml-schema-ts';
import { QName } from '../../xml-schema-ts/QName';
import { FieldOverrideService } from '../document/field-override.service';
import { XmlSchemaDocument, XmlSchemaField } from '../document/xml-schema/xml-schema-document.model';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { FieldCandidateService } from './field-candidate.service';

function mockSubstituteInfo(
  name: string,
  ns: string = 'http://test',
  type: Types = Types.Container,
): IFieldSubstituteInfo {
  return {
    qname: new QName(ns, name),
    displayName: name,
    type,
    typeQName: null,
    namedTypeFragmentRefs: [],
  };
}

describe('FieldCandidateService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    // clearMocks (vitest.config.mts) clears call data but doesn't restore vi.spyOn implementations
    // on static methods (e.g. resolveCandidateField), so later tests could see a stale spy.
    vi.restoreAllMocks();
  });

  describe('computeAddFieldCandidates', () => {
    function createXmlSchemaDocument(): XmlSchemaDocument {
      const definition = new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.XML_SCHEMA, 'test');
      return new XmlSchemaDocument(definition, new XmlSchemaCollection());
    }

    it('should return all candidates when no existing field items', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const childA = new XmlSchemaField(parent, 'ChildA', false);
      childA.type = Types.String;
      const childB = new XmlSchemaField(parent, 'ChildB', false);
      childB.type = Types.String;
      parent.fields = [childA, childB];
      doc.fields = [parent];

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, []);

      expect(result.candidates).toHaveLength(2);
      expect(result.fields).toHaveLength(2);
      expect(result.fields[0]).toBe(childA);
      expect(result.fields[1]).toBe(childB);
    });

    it('should exclude maxOccurs=1 child when slot is occupied by direct field match', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const childA = new XmlSchemaField(parent, 'ChildA', false);
      childA.type = Types.String;
      childA.maxOccurs = 1;
      const childB = new XmlSchemaField(parent, 'ChildB', false);
      childB.type = Types.String;
      childB.maxOccurs = 1;
      parent.fields = [childA, childB];
      doc.fields = [parent];

      const tree = new MappingTree(DocumentType.TARGET_BODY, 'test', DocumentDefinitionType.XML_SCHEMA);
      const existingFieldItem = new FieldItem(tree, childA);

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, [existingFieldItem]);

      expect(result.candidates).toHaveLength(1);
      expect(result.fields).toHaveLength(1);
      expect(result.fields[0]).toBe(childB);
    });

    it('should not exclude maxOccurs=unbounded child even when occupied', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const child = new XmlSchemaField(parent, 'Child', false);
      child.type = Types.String;
      child.maxOccurs = 'unbounded';
      parent.fields = [child];
      doc.fields = [parent];

      const tree = new MappingTree(DocumentType.TARGET_BODY, 'test', DocumentDefinitionType.XML_SCHEMA);
      const existingFieldItem = new FieldItem(tree, child);

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, [existingFieldItem]);

      expect(result.candidates).toHaveLength(1);
      expect(result.fields[0]).toBe(child);
    });

    it('should exclude abstract wrapper (maxOccurs=1) when a descendant substitute is mapped', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const abstractField = new XmlSchemaField(parent, 'Abstract', false);
      abstractField.type = Types.Container;
      abstractField.wrapperKind = 'abstract';
      abstractField.maxOccurs = 1;
      const concreteChild = new XmlSchemaField(abstractField, 'Concrete', false);
      concreteChild.type = Types.String;
      abstractField.fields = [concreteChild];
      parent.fields = [abstractField];
      doc.fields = [parent];

      const tree = new MappingTree(DocumentType.TARGET_BODY, 'test', DocumentDefinitionType.XML_SCHEMA);
      const existingFieldItem = new FieldItem(tree, concreteChild);

      vi.spyOn(FieldOverrideService, 'getFieldSubstitutionCandidates').mockReturnValue({
        'ns:Concrete': mockSubstituteInfo('Concrete'),
      });
      vi.spyOn(FieldCandidateService, 'resolveCandidateField').mockReturnValue(concreteChild);

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, [existingFieldItem]);

      expect(result.candidates).toHaveLength(0);
      expect(result.fields).toHaveLength(0);
    });

    it('should exclude choice wrapper (maxOccurs=1) when a member is mapped', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const choiceField = new XmlSchemaField(parent, '__choice__', false);
      choiceField.type = Types.Container;
      choiceField.wrapperKind = 'choice';
      choiceField.maxOccurs = 1;
      const memberA = new XmlSchemaField(choiceField, 'MemberA', false);
      memberA.type = Types.String;
      const memberB = new XmlSchemaField(choiceField, 'MemberB', false);
      memberB.type = Types.String;
      choiceField.fields = [memberA, memberB];
      parent.fields = [choiceField];
      doc.fields = [parent];

      const tree = new MappingTree(DocumentType.TARGET_BODY, 'test', DocumentDefinitionType.XML_SCHEMA);
      const existingFieldItem = new FieldItem(tree, memberA);

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, [existingFieldItem]);

      expect(result.candidates).toHaveLength(0);
      expect(result.fields).toHaveLength(0);
    });

    it('should not exclude choice wrapper (maxOccurs=unbounded) when a member is mapped', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const choiceField = new XmlSchemaField(parent, '__choice__', false);
      choiceField.type = Types.Container;
      choiceField.wrapperKind = 'choice';
      choiceField.maxOccurs = 'unbounded';
      const memberA = new XmlSchemaField(choiceField, 'MemberA', false);
      memberA.type = Types.String;
      const memberB = new XmlSchemaField(choiceField, 'MemberB', false);
      memberB.type = Types.String;
      choiceField.fields = [memberA, memberB];
      parent.fields = [choiceField];
      doc.fields = [parent];

      const tree = new MappingTree(DocumentType.TARGET_BODY, 'test', DocumentDefinitionType.XML_SCHEMA);
      const existingFieldItem = new FieldItem(tree, memberA);

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, [existingFieldItem]);

      expect(result.candidates).toHaveLength(2);
      expect(result.fields[0]).toBe(memberA);
      expect(result.fields[1]).toBe(memberB);
    });

    it('should dissolve sequence wrappers and include their member fields', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const seqWrapper = new XmlSchemaField(parent, 'seq', false);
      seqWrapper.wrapperKind = 'sequence';
      const seqChildA = new XmlSchemaField(seqWrapper, 'SeqChildA', false);
      seqChildA.type = Types.String;
      const seqChildB = new XmlSchemaField(seqWrapper, 'SeqChildB', false);
      seqChildB.type = Types.String;
      seqWrapper.fields = [seqChildA, seqChildB];
      parent.fields = [seqWrapper];
      doc.fields = [parent];

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, []);

      expect(result.candidates).toHaveLength(2);
      expect(result.fields[0]).toBe(seqChildA);
      expect(result.fields[1]).toBe(seqChildB);
    });

    it('should exclude maxOccurs=1 children in forEachContext', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const singleChild = new XmlSchemaField(parent, 'Single', false);
      singleChild.type = Types.String;
      singleChild.maxOccurs = 1;
      const collectionChild = new XmlSchemaField(parent, 'Collection', false);
      collectionChild.type = Types.String;
      collectionChild.maxOccurs = 'unbounded';
      parent.fields = [singleChild, collectionChild];
      doc.fields = [parent];

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, [], { forEachContext: true });

      expect(result.candidates).toHaveLength(1);
      expect(result.fields[0]).toBe(collectionChild);
    });

    it('should include all children when forEachContext is false (default)', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const singleChild = new XmlSchemaField(parent, 'Single', false);
      singleChild.type = Types.String;
      singleChild.maxOccurs = 1;
      const collectionChild = new XmlSchemaField(parent, 'Collection', false);
      collectionChild.type = Types.String;
      collectionChild.maxOccurs = 'unbounded';
      parent.fields = [singleChild, collectionChild];
      doc.fields = [parent];

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, []);

      expect(result.candidates).toHaveLength(2);
      expect(result.fields[0]).toBe(singleChild);
      expect(result.fields[1]).toBe(collectionChild);
    });

    it('should include sequence-in-choice element children as add-field candidates', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const choiceField = new XmlSchemaField(parent, '__choice__', false);
      choiceField.type = Types.Container;
      choiceField.wrapperKind = 'choice';
      choiceField.maxOccurs = 1;
      const seqWrapper = new XmlSchemaField(choiceField, '__sequence__', false);
      seqWrapper.wrapperKind = 'sequence';
      const seqChildKey = new XmlSchemaField(seqWrapper, 'key', false);
      seqChildKey.type = Types.String;
      const seqChildValue = new XmlSchemaField(seqWrapper, 'value', false);
      seqChildValue.type = Types.String;
      seqWrapper.fields = [seqChildKey, seqChildValue];
      const directMember = new XmlSchemaField(choiceField, 'dataValue', false);
      directMember.type = Types.String;
      choiceField.fields = [directMember, seqWrapper];
      parent.fields = [choiceField];
      doc.fields = [parent];

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, []);

      // choiceField itself: 1 direct member + 2 sequence children = 3 entries
      // but since choice maxOccurs=1 the whole wrapper is one slot; the resolveChoiceMembers
      // is called inside resolveFieldEntries, so we get 3 candidate entries
      expect(result.candidates).toHaveLength(3);
      expect(result.fields[0]).toBe(directMember);
      expect(result.fields[1]).toBe(seqChildKey);
      expect(result.fields[2]).toBe(seqChildValue);
    });

    it('should dissolve a choice and an abstract wrapper nested inside a sequence-in-choice branch', () => {
      // choice > [directOption, sequence[seqField, choice[innerA, innerB], abstract{Cat, Dog}]]
      // per the XSD nestedParticle model, a sequence can contain further choice/abstract/sequence
      // particles — those must be dissolved the same way as at the top level, not dropped.
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const choiceField = new XmlSchemaField(parent, '__choice__', false);
      choiceField.wrapperKind = 'choice';
      choiceField.maxOccurs = 1;
      const directOption = new XmlSchemaField(choiceField, 'directOption', false);
      directOption.type = Types.String;

      const seqWrapper = new XmlSchemaField(choiceField, '__sequence__', false);
      seqWrapper.wrapperKind = 'sequence';
      const seqField = new XmlSchemaField(seqWrapper, 'seqField', false);
      seqField.type = Types.String;

      const innerChoice = new XmlSchemaField(seqWrapper, '__choice__', false);
      innerChoice.wrapperKind = 'choice';
      const innerA = new XmlSchemaField(innerChoice, 'innerA', false);
      innerA.type = Types.String;
      const innerB = new XmlSchemaField(innerChoice, 'innerB', false);
      innerB.type = Types.String;
      innerChoice.fields = [innerA, innerB];

      const abstractField = new XmlSchemaField(seqWrapper, 'payload', false);
      abstractField.wrapperKind = 'abstract';
      const catField = new XmlSchemaField(abstractField, 'Cat', false);
      const dogField = new XmlSchemaField(abstractField, 'Dog', false);
      abstractField.fields = [catField, dogField];

      seqWrapper.fields = [seqField, innerChoice, abstractField];
      choiceField.fields = [directOption, seqWrapper];
      parent.fields = [choiceField];
      doc.fields = [parent];

      vi.spyOn(FieldOverrideService, 'getFieldSubstitutionCandidates').mockReturnValue({
        'ns:Cat': mockSubstituteInfo('Cat'),
        'ns:Dog': mockSubstituteInfo('Dog'),
      });
      vi.spyOn(FieldCandidateService, 'resolveCandidateField').mockImplementation((_wrapper, qname) =>
        qname === 'ns:Cat' ? catField : dogField,
      );

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, []);

      expect(result.fields).toEqual([directOption, seqField, innerA, innerB, catField, dogField]);
    });

    it('should dissolve sequences and apply forEachContext filter to members', () => {
      const doc = createXmlSchemaDocument();
      const parent = new XmlSchemaField(doc, 'Parent', false);
      parent.type = Types.Container;
      const seqWrapper = new XmlSchemaField(parent, 'seq', false);
      seqWrapper.wrapperKind = 'sequence';
      const singleMember = new XmlSchemaField(seqWrapper, 'Single', false);
      singleMember.type = Types.String;
      singleMember.maxOccurs = 1;
      const collectionMember = new XmlSchemaField(seqWrapper, 'Collection', false);
      collectionMember.type = Types.String;
      collectionMember.maxOccurs = 'unbounded';
      seqWrapper.fields = [singleMember, collectionMember];
      parent.fields = [seqWrapper];
      doc.fields = [parent];

      const result = FieldCandidateService.computeAddFieldCandidates(parent.fields, {}, [], { forEachContext: true });

      expect(result.candidates).toHaveLength(1);
      expect(result.fields[0]).toBe(collectionMember);
    });

    it('should extract candidate details when withDetails is true and skip them in cheap path', () => {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test-doc',
        { 'ChoiceWithNamedTypes.xsd': getChoiceWithNamedTypesXsd() },
        { namespaceUri: 'urn:candidate-details', name: 'Root' },
      );
      const doc = XmlSchemaDocumentService.createXmlSchemaDocument(definition).document!;
      const choice = doc.fields[0];
      const namespaceMap = { t: 'urn:candidate-details', xs: 'http://www.w3.org/2001/XMLSchema' };

      // Cheap path (default withDetails = false, used by isDisabled)
      const cheap = FieldCandidateService.computeAddFieldCandidates(choice.fields, namespaceMap);
      expect(cheap.candidates).toHaveLength(3);
      expect(cheap.candidates[0].typeLabel).toBeUndefined();
      expect(cheap.candidates[0].children).toBeUndefined();

      // Modal path (withDetails = true)
      const detailed = FieldCandidateService.computeAddFieldCandidates(choice.fields, namespaceMap, [], {
        withDetails: true,
      });
      expect(detailed.candidates).toHaveLength(3);
      const address = detailed.candidates.find((c) => c.label === 'Address');
      expect(address?.typeLabel).toBe('t:Address_t');
      expect(address?.children).toEqual([
        { name: 'street', typeLabel: 'xs:string' },
        { name: 'zip', typeLabel: 'xs:int' },
      ]);
      const phone = detailed.candidates.find((c) => c.label === 'Phone');
      expect(phone?.children).toEqual([{ name: 'number', typeLabel: 'xs:string' }]);
      const inline = detailed.candidates.find((c) => c.label === 'Inline');
      expect(inline?.typeLabel).toBe(Types.Container);
      expect(inline?.children).toEqual([{ name: 'value', typeLabel: 'xs:string' }]);
    });

    it('should extract abstract substitute details when withDetails is true and skip them in cheap path', () => {
      const NS_SUBSTITUTION = 'http://www.example.com/SUBSTITUTION';
      const definition = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test-doc',
        { 'FieldSubstitution.xsd': getFieldSubstitutionXsd() },
        { namespaceUri: NS_SUBSTITUTION, name: 'Zoo' },
      );
      const doc = XmlSchemaDocumentService.createXmlSchemaDocument(definition).document!;
      const zoo = doc.fields[0];
      const namespaceMap = { sub: NS_SUBSTITUTION, xs: 'http://www.w3.org/2001/XMLSchema' };

      // Cheap path (default withDetails = false)
      const cheap = FieldCandidateService.computeAddFieldCandidates(zoo.fields, namespaceMap);
      const cheapDog = cheap.candidates.find((c) => c.label === 'Dog');
      expect(cheapDog).toBeDefined();
      expect(cheapDog?.typeLabel).toBeUndefined();
      expect(cheapDog?.children).toBeUndefined();

      // Modal path (withDetails = true)
      const detailed = FieldCandidateService.computeAddFieldCandidates(zoo.fields, namespaceMap, [], {
        withDetails: true,
      });
      const detailedDog = detailed.candidates.find((c) => c.label === 'Dog');
      expect(detailedDog?.typeLabel).toBe('sub:Dog_t');
      expect(detailedDog?.children).toEqual([
        { name: 'name', typeLabel: 'xs:string' },
        { name: 'breed', typeLabel: 'xs:string' },
      ]);
    });
  });
});
