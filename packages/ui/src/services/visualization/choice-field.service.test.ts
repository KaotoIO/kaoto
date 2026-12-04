import { DocumentDefinition, DocumentDefinitionType, DocumentType, IField } from '../../models/datamapper/document';
import { IChoiceMenuGroupsConfig, IWrapperCandidate } from '../../models/datamapper/field-action';
import { FieldItem, MappingTree } from '../../models/datamapper/mapping';
import { FieldOverrideVariant, IFieldSubstituteInfo, Types } from '../../models/datamapper/types';
import {
  FieldItemNodeData,
  FieldNodeData,
  TargetDocumentNodeData,
  TargetFieldNodeData,
} from '../../models/datamapper/visualization';
import {
  getChoiceWithAbstractXsd,
  getChoiceWithNamedTypesXsd,
  getSchemaTestXsd,
  getTestDocumentXsd,
  TestUtil,
} from '../../stubs/datamapper/data-mapper';
import { QName } from '../../xml-schema-ts/QName';
import { DocumentUtilService } from '../document/document-util.service';
import { FieldOverrideService } from '../document/field-override.service';
import { WrapperSelectionService } from '../document/wrapper-selection.service';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { MappingService } from '../mapping/mapping.service';
import { SchemaPathService } from '../schema-path.service';
import { ChoiceFieldService } from './choice-field.service';
import { MappingActionService } from './mapping-action.service';
import { VisualizationService } from './visualization.service';

function mockField(overrides: Partial<IField> = {}): IField {
  return {
    name: 'field',
    displayName: 'Field',
    id: 'field-id',
    type: Types.String,
    fields: [],
    minOccurs: 1,
    maxOccurs: 1,
    namespacePrefix: null,
    namespaceURI: '',
    namedTypeFragmentRefs: [],
    typeOverride: FieldOverrideVariant.NONE,
    ...overrides,
  } as IField;
}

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

function createMappingTree(): MappingTree {
  return new MappingTree(DocumentType.TARGET_BODY, 'test-doc', DocumentDefinitionType.XML_SCHEMA);
}

function createTargetDocNodeData(): TargetDocumentNodeData {
  const targetDoc = TestUtil.createTargetOrderDoc();
  const tree = createMappingTree();
  return new TargetDocumentNodeData(targetDoc, tree);
}

function createTargetFieldNodeData(field: IField, mapping?: FieldItem): TargetFieldNodeData {
  const parentNode = createTargetDocNodeData();
  return new TargetFieldNodeData(parentNode, field, mapping);
}

function createFieldItemNodeData(fieldItem: FieldItem, wrapperField?: IField): FieldItemNodeData {
  const parentNode = createTargetDocNodeData();
  return new FieldItemNodeData(parentNode, fieldItem, wrapperField);
}

describe('ChoiceFieldService', () => {
  const namespaceMap = { xs: 'http://www.w3.org/2001/XMLSchema' };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(FieldOverrideService, 'revertFieldSubstitution').mockImplementation(() => {});
    vi.spyOn(FieldOverrideService, 'getFieldSubstitutionCandidates').mockReturnValue({});
    vi.spyOn(FieldOverrideService, 'applyFieldSubstitution').mockImplementation(() => {});
    vi.spyOn(VisualizationService, 'getChoiceMemberLabel').mockReturnValue('choice-label');
    vi.spyOn(DocumentUtilService, 'invalidateDescendants').mockImplementation(() => {});
    vi.spyOn(WrapperSelectionService, 'setChoiceSelection').mockImplementation(() => {});
    vi.spyOn(WrapperSelectionService, 'clearChoiceSelection').mockImplementation(() => {});
    vi.spyOn(WrapperSelectionService, 'clearDescendantWrapperSelections').mockImplementation(() => {});
    vi.spyOn(MappingService, 'updateFieldItemField').mockImplementation((item) => item);
    vi.spyOn(SchemaPathService, 'build').mockReturnValue('mock-schema-path');
  });

  describe('fieldToCandidate', () => {
    it('should use getChoiceMemberLabel for choice wrapper fields', () => {
      const field = mockField({ wrapperKind: 'choice', type: Types.Container });
      vi.spyOn(VisualizationService, 'getChoiceMemberLabel').mockReturnValue('(email | phone)');

      const result = ChoiceFieldService.fieldToCandidate(field, 'key1', 0);

      expect(result.label).toBe('(email | phone)');
      expect(VisualizationService.getChoiceMemberLabel).toHaveBeenCalledWith(field);
    });

    it('should use displayName for non-choice fields', () => {
      const field = mockField({ displayName: 'EmailAddress', type: Types.String });

      const result = ChoiceFieldService.fieldToCandidate(field, 'key1', 2);

      expect(result.label).toBe('EmailAddress');
      expect(result.typeBadge).toBe(Types.String);
      expect(result.selection).toEqual({ memberIndex: 2 });
    });

    it('should fall back to name when displayName is empty', () => {
      const field = mockField({ displayName: '', name: 'fallbackName' });

      const result = ChoiceFieldService.fieldToCandidate(field, 'key1', 0);

      expect(result.label).toBe('fallbackName');
    });

    it('should populate children with all direct children and their types', () => {
      const children = [
        mockField({ displayName: 'A', name: 'a' }),
        mockField({ displayName: 'B', name: 'b' }),
        mockField({ displayName: 'C', name: 'c' }),
        mockField({ displayName: 'D', name: 'd' }),
        mockField({ displayName: 'E', name: 'e' }),
      ];
      const field = mockField({ fields: children });

      const result = ChoiceFieldService.fieldToCandidate(field, 'key1', 0, {}, true);

      expect(result.children?.map((c) => c.name)).toEqual(['A', 'B', 'C', 'D', 'E']);
      expect(result.children?.[0].typeLabel).toBe(children[0].type);
    });

    it('should return undefined children for field with no children', () => {
      const field = mockField({ fields: [] });

      const result = ChoiceFieldService.fieldToCandidate(field, 'key1', 0, {}, true);

      expect(result.children).toBeUndefined();
    });

    it('should use getChoiceMemberLabel for sequence wrapper fields', () => {
      const field = mockField({
        wrapperKind: 'sequence',
        type: Types.Container,
        fields: [mockField({ name: 'key', displayName: 'key' }), mockField({ name: 'value', displayName: 'value' })],
      });
      vi.spyOn(VisualizationService, 'getChoiceMemberLabel').mockReturnValue('(key | value)');

      const result = ChoiceFieldService.fieldToCandidate(field, '2', 2);

      expect(result.label).toBe('(key | value)');
      expect(result.typeBadge).toBe(Types.Container);
      expect(result.selection).toEqual({ memberIndex: 2 });
      expect(VisualizationService.getChoiceMemberLabel).toHaveBeenCalledWith(field);
    });
  });

  describe('dissolveChoiceMembers', () => {
    it('should dissolve abstract members into substitution candidates', () => {
      const abstractMember = mockField({ wrapperKind: 'abstract' });
      vi.spyOn(FieldOverrideService, 'getFieldSubstitutionCandidates').mockReturnValue({
        'ns:Cat': mockSubstituteInfo('Cat'),
        'ns:Dog': mockSubstituteInfo('Dog'),
      });

      const result = ChoiceFieldService.dissolveChoiceMembers([abstractMember], namespaceMap);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual(
        expect.objectContaining({
          key: '0:ns:Cat',
          label: 'Cat',
          selection: { memberIndex: 0, substituteQName: 'ns:Cat' },
        }),
      );
      expect(result[1]).toEqual(
        expect.objectContaining({
          key: '0:ns:Dog',
          label: 'Dog',
          selection: { memberIndex: 0, substituteQName: 'ns:Dog' },
        }),
      );
    });

    it('should produce one candidate for a sequence member with dissolved label', () => {
      const sequenceMember = mockField({
        wrapperKind: 'sequence',
        type: Types.Container,
        fields: [mockField({ name: 'key', displayName: 'key' }), mockField({ name: 'value', displayName: 'value' })],
      });
      vi.spyOn(VisualizationService, 'getChoiceMemberLabel').mockReturnValue('(key | value)');

      const result = ChoiceFieldService.buildChoiceCandidates([sequenceMember], namespaceMap);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(
        expect.objectContaining({
          key: '0',
          label: '(key | value)',
          typeBadge: Types.Container,
          selection: { memberIndex: 0 },
        }),
      );
      expect(result[0].children?.map((c) => c.name)).toEqual(['key', 'value']);
    });

    it('should pass through normal members via fieldToCandidate', () => {
      const normalMember = mockField({ name: 'email', displayName: 'Email', type: Types.String });

      const result = ChoiceFieldService.dissolveChoiceMembers([normalMember], namespaceMap);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(
        expect.objectContaining({
          key: '0',
          label: 'Email',
          typeBadge: Types.String,
          selection: { memberIndex: 0 },
        }),
      );
    });

    it('should handle mixed members in correct order', () => {
      const normal = mockField({ name: 'email', displayName: 'Email', type: Types.String });
      const abstract = mockField({ wrapperKind: 'abstract' });
      const sequence = mockField({
        wrapperKind: 'sequence',
        fields: [mockField({ name: 'key', displayName: 'key' }), mockField({ name: 'value', displayName: 'value' })],
      });
      vi.spyOn(FieldOverrideService, 'getFieldSubstitutionCandidates').mockReturnValue({
        'ns:Cat': mockSubstituteInfo('Cat'),
      });
      vi.spyOn(VisualizationService, 'getChoiceMemberLabel').mockReturnValue('(key | value)');

      const result = ChoiceFieldService.dissolveChoiceMembers([normal, abstract, sequence], namespaceMap);

      expect(result).toHaveLength(3);
      expect(result[0].key).toBe('0');
      expect(result[0].selection.memberIndex).toBe(0);
      expect(result[1].key).toBe('1:ns:Cat');
      expect(result[1].selection.memberIndex).toBe(1);
      expect(result[2].key).toBe('2');
      expect(result[2].selection.memberIndex).toBe(2);
    });
  });

  describe('dissolveChoiceMembers (additional)', () => {
    it('should include children for complex members when details are requested', () => {
      const member = mockField({
        name: 'address',
        displayName: 'Address',
        type: Types.Container,
        fields: [mockField({ displayName: 'Street' }), mockField({ displayName: 'City' })],
      });
      const result = ChoiceFieldService.buildChoiceCandidates([member], namespaceMap);

      expect(result[0].children?.map((c) => c.name)).toEqual(['Street', 'City']);
    });

    it('should handle empty members list', () => {
      expect(ChoiceFieldService.dissolveChoiceMembers([], namespaceMap)).toEqual([]);
    });
  });

  describe('dissolveChoiceMembers candidate details from schema', () => {
    const NS_T = 'urn:candidate-details';
    const NS_CHOICE_ABSTRACT = 'http://www.example.com/CHOICE_ABSTRACT';

    function loadDocument(fileName: string, xsd: string, namespaceUri: string, rootName: string) {
      const definition = new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        'test-doc',
        { [fileName]: xsd },
        { namespaceUri, name: rootName },
      );
      const document = XmlSchemaDocumentService.createXmlSchemaDocument(definition).document;
      if (!document) throw new Error(`Failed to create ${fileName}`);
      return document;
    }

    function loadChoiceMembers(fileName: string, xsd: string, namespaceUri: string, rootName: string): IField[] {
      const document = loadDocument(fileName, xsd, namespaceUri, rootName);
      const findChoice = (field: IField): IField | undefined =>
        field.wrapperKind === 'choice' ? field : field.fields.map(findChoice).find(Boolean);
      const choice = document.fields.map(findChoice).find(Boolean);
      if (!choice) throw new Error(`No choice found in ${fileName}`);
      return choice.fields;
    }

    const detailsNamespaceMap = { t: NS_T, xs: 'http://www.w3.org/2001/XMLSchema' };

    beforeEach(() => {
      // These tests parse real schemas, so they need the real substitution lookup instead of the file-level stubs.
      vi.restoreAllMocks();
    });

    it('should skip details in the default cheap path for inline context menus', () => {
      const members = loadChoiceMembers('ChoiceWithNamedTypes.xsd', getChoiceWithNamedTypesXsd(), NS_T, 'Root');
      const candidates = ChoiceFieldService.dissolveChoiceMembers(members, detailsNamespaceMap);
      expect(candidates[0].typeLabel).toBeUndefined();
      expect(candidates[0].children).toBeUndefined();
    });

    it('should read the children of a member declared with a named complex type without resolving it', () => {
      const members = loadChoiceMembers('ChoiceWithNamedTypes.xsd', getChoiceWithNamedTypesXsd(), NS_T, 'Root');
      const address = members.find((m) => m.name === 'Address')!;
      expect(address.fields).toHaveLength(0);

      const [candidate] = ChoiceFieldService.buildChoiceCandidates(members, detailsNamespaceMap);

      expect(candidate.typeLabel).toBe('t:Address_t');
      expect(candidate.children).toEqual([
        { name: 'street', typeLabel: 'xs:string' },
        { name: 'zip', typeLabel: 'xs:int' },
      ]);
      expect(address.fields).toHaveLength(0);
    });

    it('should read the children of a member declared as a global element ref', () => {
      const members = loadChoiceMembers('ChoiceWithNamedTypes.xsd', getChoiceWithNamedTypesXsd(), NS_T, 'Root');

      const candidates = ChoiceFieldService.buildChoiceCandidates(members, detailsNamespaceMap);

      const phone = candidates.find((c) => c.label === 'Phone');
      expect(phone?.children).toEqual([{ name: 'number', typeLabel: 'xs:string' }]);
    });

    it('should fall back to the type category for an anonymous inline type', () => {
      const members = loadChoiceMembers('ChoiceWithNamedTypes.xsd', getChoiceWithNamedTypesXsd(), NS_T, 'Root');

      const candidates = ChoiceFieldService.buildChoiceCandidates(members, detailsNamespaceMap);

      const inline = candidates.find((c) => c.label === 'Inline');
      expect(inline?.typeLabel).toBe(Types.Container);
      expect(inline?.children).toEqual([{ name: 'value', typeLabel: 'xs:string' }]);
    });

    it('should give abstract-in-choice candidates the type and children of their substitute element', () => {
      const members = loadChoiceMembers(
        'ChoiceWithAbstract.xsd',
        getChoiceWithAbstractXsd(),
        NS_CHOICE_ABSTRACT,
        'Notification',
      );

      const candidates = ChoiceFieldService.buildChoiceCandidates(members, { ca: NS_CHOICE_ABSTRACT });

      const email = candidates.find((c) => c.label === 'Email');
      const sms = candidates.find((c) => c.label === 'SMS');
      expect(email?.typeLabel).toBe('ca:Email_t');
      expect(email?.children?.map((c) => c.name)).toEqual(expect.arrayContaining(['content', 'subject']));
      expect(sms?.typeLabel).toBe('ca:SMS_t');
      expect(sms?.children?.map((c) => c.name)).toEqual(expect.arrayContaining(['content', 'phoneNumber']));
    });

    it('should show nested choices as single choice rows, dissolve sequences, and prefix attributes on SchemaTest.xsd PersonType', () => {
      const NS_SCHEMA_TEST = 'http://www.example.com/test';
      const document = loadDocument('SchemaTest.xsd', getSchemaTestXsd(), NS_SCHEMA_TEST, 'Root');
      const person = document.fields[0].fields.find((f) => f.name === 'person')!;
      const schemaNsMap = { test: NS_SCHEMA_TEST, xs: 'http://www.w3.org/2001/XMLSchema' };

      const candidate = ChoiceFieldService.fieldToCandidate(person, '0', 0, schemaNsMap, true);

      expect(candidate.typeLabel).toBe('test:PersonType');
      expect(candidate.children).toEqual([
        { name: '@id', typeLabel: 'xs:string' },
        { name: '@version', typeLabel: 'xs:string' },
        { name: '@status', typeLabel: 'xs:string' },
        { name: 'name', typeLabel: 'xs:string' },
        { name: 'street', typeLabel: 'xs:string' },
        { name: 'city', typeLabel: 'xs:string' },
        { name: 'email | phone | fax', typeLabel: 'choice' },
        { name: 'createdBy', typeLabel: 'xs:string' },
        { name: 'createdDate', typeLabel: 'xs:string' },
      ]);
    });

    it('should show nested choice as one choice row inside a sequence-in-choice branch from TestDocument.xsd', () => {
      const NS_TEST_DOC = 'io.kaoto.datamapper.poc.test';
      const document = loadDocument('TestDocument.xsd', getTestDocumentXsd(), NS_TEST_DOC, 'TestDocument');
      const nestedChoiceInSeq = document.fields[0].fields.find((f) => f.name === 'NestedChoiceInSequenceElement')!;
      const choiceWrapper = nestedChoiceInSeq.fields[0];
      const testDocNsMap = { ns0: NS_TEST_DOC, xs: 'http://www.w3.org/2001/XMLSchema' };

      const candidates = ChoiceFieldService.buildChoiceCandidates(choiceWrapper.fields, testDocNsMap);
      const seqCandidate = candidates.find((c) => c.label === 'seqKey, (innerA | innerB)');

      expect(seqCandidate?.children).toEqual([
        { name: 'seqKey', typeLabel: 'xs:string' },
        { name: 'innerA | innerB', typeLabel: 'choice' },
      ]);
    });

    it('should dissolve nested sequence wrappers defensively while keeping nested choices as a single choice row', () => {
      // The XSD parser flattens non-choice sequences eagerly, so a mock wrapper directly exercises dissolveSequenceWrappers.
      const street = mockField({ name: 'street', displayName: 'street', type: Types.String });
      const email = mockField({ name: 'email', displayName: 'email', type: Types.String });
      const phone = mockField({ name: 'phone', displayName: 'phone', type: Types.String });
      const choiceWrapper = mockField({
        name: '__choice__',
        displayName: 'choice',
        wrapperKind: 'choice',
        fields: [email, phone],
      });
      const seqWrapper = mockField({
        name: '__sequence__',
        displayName: 'sequence',
        wrapperKind: 'sequence',
        fields: [street, choiceWrapper],
      });
      const member = mockField({
        name: 'Address',
        displayName: 'Address',
        type: Types.Container,
        fields: [seqWrapper],
      });

      const [candidate] = ChoiceFieldService.buildChoiceCandidates([member], {});

      expect(candidate.children).toEqual([
        { name: 'street', typeLabel: Types.String },
        { name: 'email | phone', typeLabel: 'choice' },
      ]);
    });
  });

  describe('getChoiceFieldDisplayName', () => {
    it('should use getChoiceMemberLabel for choice wrapper', () => {
      const field = mockField({ wrapperKind: 'choice' });
      vi.spyOn(VisualizationService, 'getChoiceMemberLabel').mockReturnValue('(A | B)');

      const result = ChoiceFieldService.getChoiceFieldDisplayName(field);

      expect(result).toBe('(A | B)');
      expect(VisualizationService.getChoiceMemberLabel).toHaveBeenCalledWith(field);
    });

    it('should use getChoiceMemberLabel for sequence wrapper', () => {
      const field = mockField({ wrapperKind: 'sequence' });
      vi.spyOn(VisualizationService, 'getChoiceMemberLabel').mockReturnValue('key, value');

      const result = ChoiceFieldService.getChoiceFieldDisplayName(field);

      expect(result).toBe('key, value');
      expect(VisualizationService.getChoiceMemberLabel).toHaveBeenCalledWith(field);
    });

    it('should use displayName for non-choice field', () => {
      const field = mockField({ displayName: 'MyField' });

      const result = ChoiceFieldService.getChoiceFieldDisplayName(field);

      expect(result).toBe('MyField');
    });

    it('should fall back to name when displayName is empty', () => {
      const field = mockField({ displayName: '', name: 'fallback' });

      const result = ChoiceFieldService.getChoiceFieldDisplayName(field);

      expect(result).toBe('fallback');
    });
  });

  describe('dispatchChoiceSelection', () => {
    it('should route to per-instance when target side and maxOccurs > 1', () => {
      const memberField = mockField({ name: 'email' });
      const wrapper = mockField({ maxOccurs: 2, fields: [memberField] });
      const tree = createMappingTree();
      const fieldItem = new FieldItem(tree, wrapper);
      const nodeData = createFieldItemNodeData(fieldItem);
      vi.spyOn(MappingActionService, 'getOrCreateFieldItem').mockReturnValue(fieldItem);
      vi.spyOn(MappingService, 'createFieldItem').mockReturnValue(new FieldItem(tree, memberField));

      ChoiceFieldService.dispatchChoiceSelection(nodeData, wrapper, { memberIndex: 0 }, namespaceMap, true);

      expect(WrapperSelectionService.setChoiceSelection).not.toHaveBeenCalled();
      expect(MappingService.updateFieldItemField).toHaveBeenCalledWith(fieldItem, memberField);
    });

    it('should route to document-level otherwise', () => {
      const ownerDocument = TestUtil.createTargetOrderDoc();
      const wrapper = mockField({ maxOccurs: 1, ownerDocument });
      const nodeData = {} as FieldNodeData;

      ChoiceFieldService.dispatchChoiceSelection(nodeData, wrapper, { memberIndex: 0 }, namespaceMap, false);

      expect(WrapperSelectionService.setChoiceSelection).toHaveBeenCalledWith(ownerDocument, wrapper, 0, namespaceMap);
    });

    it('should route to document-level on the target side when only the selected member repeats', () => {
      const ownerDocument = TestUtil.createTargetOrderDoc();
      const memberField = mockField({ name: 'email', maxOccurs: 'unbounded' });
      const wrapper = mockField({ maxOccurs: 1, ownerDocument, fields: [memberField] });
      const nodeData = createTargetFieldNodeData(wrapper);

      ChoiceFieldService.dispatchChoiceSelection(nodeData, wrapper, { memberIndex: 0 }, namespaceMap, true);

      expect(WrapperSelectionService.setChoiceSelection).toHaveBeenCalledWith(ownerDocument, wrapper, 0, namespaceMap);
      expect(MappingService.updateFieldItemField).not.toHaveBeenCalled();
    });
  });

  describe('clearChoiceSelectionOnField', () => {
    it('should route to per-instance when target side and maxOccurs > 1', () => {
      const wrapper = mockField({ maxOccurs: 2 });
      const tree = createMappingTree();
      const fieldItem = new FieldItem(tree, wrapper);
      const nodeData = createFieldItemNodeData(fieldItem);

      ChoiceFieldService.clearChoiceSelectionOnField(nodeData, wrapper, namespaceMap, true);

      expect(WrapperSelectionService.clearChoiceSelection).not.toHaveBeenCalled();
      expect(MappingService.updateFieldItemField).toHaveBeenCalledWith(fieldItem, wrapper);
    });

    it('should route to document-level when source side', () => {
      const ownerDocument = TestUtil.createTargetOrderDoc();
      const wrapper = mockField({ maxOccurs: 1, ownerDocument });
      const nodeData = {} as FieldNodeData;

      ChoiceFieldService.clearChoiceSelectionOnField(nodeData, wrapper, namespaceMap, false);

      expect(WrapperSelectionService.clearDescendantWrapperSelections).toHaveBeenCalledWith(wrapper, namespaceMap);
      expect(DocumentUtilService.invalidateDescendants).toHaveBeenCalled();
      expect(WrapperSelectionService.clearChoiceSelection).toHaveBeenCalledWith(ownerDocument, wrapper, namespaceMap);
    });

    it('should route to document-level when maxOccurs is 1 and target side', () => {
      const ownerDocument = TestUtil.createTargetOrderDoc();
      const wrapper = mockField({ maxOccurs: 1, ownerDocument });
      const tree = createMappingTree();
      const fieldItem = new FieldItem(tree, wrapper);
      const nodeData = createTargetFieldNodeData(wrapper, fieldItem);

      ChoiceFieldService.clearChoiceSelectionOnField(nodeData, wrapper, namespaceMap, true);

      expect(WrapperSelectionService.clearDescendantWrapperSelections).toHaveBeenCalledWith(wrapper, namespaceMap);
      expect(DocumentUtilService.invalidateDescendants).toHaveBeenCalled();
      expect(WrapperSelectionService.clearChoiceSelection).toHaveBeenCalledWith(ownerDocument, wrapper, namespaceMap);
    });
  });

  describe('resolveChoiceWrapper', () => {
    it('should return choiceWrapperMemberField when isChoiceWrapperMember is true', () => {
      const choiceField = mockField({ wrapperKind: 'choice' });
      const fallback = mockField();

      const result = ChoiceFieldService.resolveChoiceWrapper(true, choiceField, fallback);

      expect(result).toBe(choiceField);
    });

    it('should return fallback when isChoiceWrapperMember is false', () => {
      const choiceField = mockField({ wrapperKind: 'choice' });
      const fallback = mockField();

      const result = ChoiceFieldService.resolveChoiceWrapper(false, choiceField, fallback);

      expect(result).toBe(fallback);
    });
  });

  describe('resolveMemberSelectedKey', () => {
    it('should return null when nodeData is not FieldItemNodeData', () => {
      const nodeData = {} as FieldNodeData;

      const result = ChoiceFieldService.resolveMemberSelectedKey(nodeData, mockField(), [], namespaceMap);

      expect(result).toBeNull();
    });

    it('should return null when wrapper is undefined', () => {
      const field = mockField();
      const tree = createMappingTree();
      const fieldItem = new FieldItem(tree, field);
      const nodeData = createFieldItemNodeData(fieldItem);

      const result = ChoiceFieldService.resolveMemberSelectedKey(nodeData, undefined, [], namespaceMap);

      expect(result).toBeNull();
    });

    it('should return null when member field not in wrapper.fields and no parent', () => {
      const memberField = mockField({ name: 'unknown' });
      const wrapper = mockField({ fields: [] });
      const tree = createMappingTree();
      const fieldItem = new FieldItem(tree, memberField);
      const nodeData = createFieldItemNodeData(fieldItem);

      const result = ChoiceFieldService.resolveMemberSelectedKey(nodeData, wrapper, [], namespaceMap);

      expect(result).toBeNull();
    });

    it('should resolve via parent when idx < 0 with abstract parent', () => {
      const abstractParent = mockField({ wrapperKind: 'abstract' }) as IField;
      const memberField = mockField({ name: 'Cat', namespaceURI: 'http://test', parent: abstractParent });
      const wrapper = mockField({ fields: [abstractParent] });
      const tree = createMappingTree();
      const fieldItem = new FieldItem(tree, memberField);
      const nodeData = createFieldItemNodeData(fieldItem);
      vi.spyOn(FieldOverrideService, 'getFieldSubstitutionCandidates').mockReturnValue({
        'ns:Cat': mockSubstituteInfo('Cat'),
      });
      const dissolved = [
        {
          key: '0:ns:Cat',
          label: 'Cat',
          typeBadge: Types.Container,
          selection: { memberIndex: 0, substituteQName: 'ns:Cat' },
        },
      ];

      const result = ChoiceFieldService.resolveMemberSelectedKey(nodeData, wrapper, dissolved, namespaceMap);

      expect(result).toBe('0:ns:Cat');
    });

    it('should return matching dissolved key when idx >= 0', () => {
      const memberField = mockField({ name: 'email' });
      const wrapper = mockField({ fields: [memberField] });
      const tree = createMappingTree();
      const fieldItem = new FieldItem(tree, memberField);
      const nodeData = createFieldItemNodeData(fieldItem);
      const dissolved = [{ key: '0', label: 'Email', typeBadge: Types.String, selection: { memberIndex: 0 } }];

      const result = ChoiceFieldService.resolveMemberSelectedKey(nodeData, wrapper, dissolved, namespaceMap);

      expect(result).toBe('0');
    });

    it('should return null when idx >= 0 but no dissolved match', () => {
      const memberField = mockField({ name: 'email' });
      const wrapper = mockField({ fields: [memberField] });
      const tree = createMappingTree();
      const fieldItem = new FieldItem(tree, memberField);
      const nodeData = createFieldItemNodeData(fieldItem);

      const result = ChoiceFieldService.resolveMemberSelectedKey(nodeData, wrapper, [], namespaceMap);

      expect(result).toBeNull();
    });
  });

  describe('resolveSelectedModalKey', () => {
    it('should return memberSelectedKey when isChoiceWrapperMember is true', () => {
      const result = ChoiceFieldService.resolveSelectedModalKey(true, 'key1', undefined, []);

      expect(result).toBe('key1');
    });

    it('should return null when selectedMemberIndex is undefined', () => {
      const wrapper = mockField();

      const result = ChoiceFieldService.resolveSelectedModalKey(false, null, wrapper, []);

      expect(result).toBeNull();
    });

    it('should match dissolved with substituteQName for abstract member', () => {
      const qname = new QName('http://test', 'Cat');
      const abstractMember = mockField({
        wrapperKind: 'abstract',
        selectedMemberQName: qname,
      });
      const wrapper = mockField({ selectedMemberIndex: 0, fields: [abstractMember] });
      const dissolved = [
        {
          key: '0:ns:Cat',
          label: 'Cat',
          typeBadge: Types.Container,
          selection: { memberIndex: 0, substituteQName: qname.toString() },
        },
      ];

      const result = ChoiceFieldService.resolveSelectedModalKey(false, null, wrapper, dissolved);

      expect(result).toBe('0:ns:Cat');
    });

    it('should match dissolved without substituteQName for normal member', () => {
      const normalMember = mockField({ name: 'email' });
      const wrapper = mockField({ selectedMemberIndex: 0, fields: [normalMember] });
      const dissolved = [{ key: '0', label: 'Email', typeBadge: Types.String, selection: { memberIndex: 0 } }];

      const result = ChoiceFieldService.resolveSelectedModalKey(false, null, wrapper, dissolved);

      expect(result).toBe('0');
    });

    it('should return null when no dissolved candidate matches', () => {
      const normalMember = mockField({ name: 'email' });
      const wrapper = mockField({ selectedMemberIndex: 0, fields: [normalMember] });

      const result = ChoiceFieldService.resolveSelectedModalKey(false, null, wrapper, []);

      expect(result).toBeNull();
    });
  });

  describe('buildMenuGroups', () => {
    function baseChoiceConfig(overrides: Partial<IChoiceMenuGroupsConfig> = {}): IChoiceMenuGroupsConfig {
      return {
        isChoiceWrapper: false,
        isChoiceWrapperMember: false,
        isNestedSelectedChoice: false,
        isSelectedChoice: false,
        dissolved: [],
        selectedModalKey: null,
        selectSelfAction: undefined,
        clearChoiceAction: { label: 'Clear choice', onClick: vi.fn() },
        changeMemberAction: { label: 'Change member', onClick: vi.fn() },
        onSelectChoiceMember: vi.fn(),
        onOpenChoiceModal: vi.fn(),
        selectedIcon: 'selected-icon',
        unselectedIcon: 'unselected-icon',
        ...overrides,
      };
    }

    function makeDissolved(count: number): IWrapperCandidate[] {
      return Array.from({ length: count }, (_, i) => ({
        key: `${i}`,
        label: `Member${i}`,
        typeBadge: Types.String,
        selection: { memberIndex: i },
      }));
    }

    it('should build inline member actions when dissolved <= 10', () => {
      const config = baseChoiceConfig({
        isChoiceWrapper: true,
        dissolved: makeDissolved(3),
        selectedModalKey: '1',
        selectSelfAction: { label: 'Select self', onClick: vi.fn() },
      });

      const groups = ChoiceFieldService.buildMenuGroups(config);

      expect(groups).toHaveLength(3);
      expect(groups[0].actions[0].label).toBe('Select self');
      expect(groups[1].actions).toHaveLength(3);
      expect(groups[1].actions[0].icon).toBe('unselected-icon');
      expect(groups[1].actions[1].icon).toBe('selected-icon');
      expect(groups[2].actions[0].label).toBe('Clear choice');
    });

    it('should show modal button when dissolved > 10', () => {
      const config = baseChoiceConfig({
        isChoiceWrapper: true,
        dissolved: makeDissolved(11),
      });

      const groups = ChoiceFieldService.buildMenuGroups(config);

      expect(groups[1].actions).toHaveLength(1);
      expect(groups[1].actions[0].label).toBe('Select Member...');
      expect(groups[1].actions[0].testId).toBe('open-choice-modal');
    });

    it('should omit selectSelfAction for choice wrapper members', () => {
      const config = baseChoiceConfig({
        isChoiceWrapperMember: true,
        dissolved: makeDissolved(2),
        selectSelfAction: { label: 'Select self', onClick: vi.fn() },
      });

      const groups = ChoiceFieldService.buildMenuGroups(config);

      expect(groups[0].actions).toHaveLength(0);
    });

    it('should add clear+change group when isNestedSelectedChoice', () => {
      const clearAction = { label: 'Clear choice', onClick: vi.fn() };
      const changeAction = { label: 'Change member', onClick: vi.fn() };
      const config = baseChoiceConfig({
        isChoiceWrapper: true,
        isNestedSelectedChoice: true,
        dissolved: makeDissolved(2),
        clearChoiceAction: clearAction,
        changeMemberAction: changeAction,
      });

      const groups = ChoiceFieldService.buildMenuGroups(config);

      const lastGroup = groups[groups.length - 1];
      expect(lastGroup.actions).toEqual([clearAction, changeAction]);
    });

    it('should return clear+change for selected choice (non-wrapper)', () => {
      const clearAction = { label: 'Clear choice', onClick: vi.fn() };
      const changeAction = { label: 'Change member', onClick: vi.fn() };
      const config = baseChoiceConfig({
        isSelectedChoice: true,
        clearChoiceAction: clearAction,
        changeMemberAction: changeAction,
      });

      const groups = ChoiceFieldService.buildMenuGroups(config);

      expect(groups).toHaveLength(1);
      expect(groups[0].actions).toEqual([clearAction, changeAction]);
    });

    it('should return empty when dissolved is empty and no selectSelfAction', () => {
      const config = baseChoiceConfig({
        isChoiceWrapper: true,
        dissolved: [],
        selectSelfAction: undefined,
      });

      const groups = ChoiceFieldService.buildMenuGroups(config);

      expect(groups).toEqual([]);
    });

    it('should include selectSelfAction for selected choice', () => {
      const selectSelf = { label: 'Select self', onClick: vi.fn() };
      const config = baseChoiceConfig({
        isSelectedChoice: true,
        selectSelfAction: selectSelf,
      });

      const groups = ChoiceFieldService.buildMenuGroups(config);

      expect(groups[0].actions).toContainEqual(selectSelf);
    });
  });
});
