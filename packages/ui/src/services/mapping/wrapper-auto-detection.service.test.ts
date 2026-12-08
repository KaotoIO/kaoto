import {
  BaseField,
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
  IField,
  PrimitiveDocument,
  RootElementOption,
} from '../../models/datamapper/document';
import {
  CopyOfSelector,
  FieldItem,
  ForEachItem,
  IfItem,
  MappingTree,
  ValueOfSelector,
} from '../../models/datamapper/mapping';
import { NS_XSL } from '../../models/datamapper/standard-namespaces';
import { FieldOverrideVariant } from '../../models/datamapper/types';
import { PathExpression } from '../../models/datamapper/xpath';
import { findField, parseXsdDocument } from '../../stubs/datamapper/cardinality-test-helpers';
import {
  getCartJsonSchema,
  getChoiceRepeatingAbstractXsd,
  getChoiceWithAbstractXsd,
  getFieldSubstitutionXsd,
  getNonAbstractSubstitutionXsd,
  getOptionalWrapperMembersXsd,
  getSchemaTestXsd,
  getTestDocumentXsd,
  TestUtil,
} from '../../stubs/datamapper/data-mapper';
import { DocumentUtilService } from '../document/document-util.service';
import { FieldOverrideService } from '../document/field-override.service';
import { JsonSchemaField } from '../document/json-schema/json-schema-document.model';
import { WrapperSelectionService } from '../document/wrapper-selection.service';
import { XmlSchemaDocumentService } from '../document/xml-schema/xml-schema-document.service';
import { XPathService } from '../xpath/xpath.service';
import { CopyOfPlacementService } from './copy-of-placement.service';
import { MappingSerializerService } from './mapping-serializer.service';
import { WrapperAutoDetectionService } from './wrapper-auto-detection.service';

const NS_SUBSTITUTION = 'http://www.example.com/SUBSTITUTION';
const NS_CHOICE_ABSTRACT = 'http://www.example.com/CHOICE_ABSTRACT';
const NS_SCHEMA_TEST = 'http://www.example.com/test';
const NS_NONABSTRACT = 'http://www.example.com/NONABSTRACT';

const NOTIFICATION_ROOT: RootElementOption = { namespaceUri: NS_CHOICE_ABSTRACT, name: 'Notification' };

function createTargetDoc(
  schemaContent: string,
  schemaFileName: string,
  options?: {
    definition?: DocumentDefinition;
    rootElementChoice?: RootElementOption;
    namespaceMap?: Record<string, string>;
  },
): IDocument {
  const def =
    options?.definition ??
    new DocumentDefinition(
      DocumentType.TARGET_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        [schemaFileName]: schemaContent,
      },
      options?.rootElementChoice,
    );
  const result = XmlSchemaDocumentService.createXmlSchemaDocument(def, options?.namespaceMap);
  if (result.validationStatus !== 'success' || !result.document) {
    throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
  }
  return result.document;
}

/** Detection is part of {@link MappingSerializerService.deserialize}, so this just deserializes. */
function deserializeAndAutoDetect(xslt: string, targetDocument: IDocument): MappingTree {
  const mappingTree = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, DocumentDefinitionType.XML_SCHEMA);
  const sourceParameterMap = new Map<string, IDocument>();
  MappingSerializerService.deserialize(xslt, targetDocument, mappingTree, sourceParameterMap);
  return mappingTree;
}

function makeXslt(namespaces: Record<string, string>, body: string): string {
  const nsAttrs = Object.entries(namespaces)
    .map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
    .join(' ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="3.0" xmlns:xsl="${NS_XSL}" ${nsAttrs}>
  <xsl:output method="xml" indent="yes"/>
  <xsl:template match="/">
${body}
  </xsl:template>
</xsl:stylesheet>`;
}

describe('WrapperAutoDetectionService', () => {
  describe('abstract field auto-detection', () => {
    it('should set selectedMemberQName when concrete element at abstract position has maxOccurs=1', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <ns0:Nickname>test</ns0:Nickname>
    </ns0:Zoo>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);
      const abstractLabel = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel).toBeDefined();
      expect(abstractLabel!.selectedMemberQName).toBeDefined();
      expect(abstractLabel!.selectedMemberQName!.getLocalPart()).toBe('Nickname');

      const zooFieldItem = mappingTree.children[0] as FieldItem;
      const nicknameFieldItem = zooFieldItem.children[0] as FieldItem;
      expect(nicknameFieldItem.isUserCreated).toBe(true);

      const subs = targetDoc.definition.fieldSubstitutions;
      expect(subs).toBeDefined();
      expect(subs!.some((s) => s.name.includes('Nickname'))).toBe(true);
    });

    it('should set selectedMemberQName when a bare copy-of resolves to the abstract member', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <xsl:copy-of select="/ns0:Zoo/ns0:Nickname"/>
    </ns0:Zoo>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);
      const abstractLabel = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel).toBeDefined();
      expect(abstractLabel!.selectedMemberQName).toBeDefined();
      expect(abstractLabel!.selectedMemberQName!.getLocalPart()).toBe('Nickname');

      const zooFieldItem = mappingTree.children[0] as FieldItem;
      const copyOf = zooFieldItem.children.find((c) => c instanceof CopyOfSelector) as CopyOfSelector;
      expect(copyOf).toBeDefined();

      const subs = targetDoc.definition.fieldSubstitutions;
      expect(subs).toBeDefined();
      expect(subs!.some((s) => s.name.includes('Nickname'))).toBe(true);
    });

    it('should NOT auto-detect when a bare copy-of is not 1-to-1 with the abstract member', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <xsl:copy-of select="/ns0:Zoo/ns0:Nickname, /ns0:Zoo/ns0:Other"/>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const abstractLabel = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel!.selectedMemberQName).toBeUndefined();
    });

    it('should NOT auto-detect when a bare copy-of is inside xsl:if', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <xsl:if test="true()">
        <xsl:copy-of select="/ns0:Zoo/ns0:Nickname"/>
      </xsl:if>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const abstractLabel = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel!.selectedMemberQName).toBeUndefined();
    });

    it('should not let a rejected conditional candidate block a later unconditional one for the same wrapper', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <xsl:if test="true()">
        <ns0:Nickname>conditional</ns0:Nickname>
      </xsl:if>
      <ns0:Nickname>unconditional</ns0:Nickname>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const abstractLabel = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel!.selectedMemberQName).toBeDefined();
      expect(abstractLabel!.selectedMemberQName!.getLocalPart()).toBe('Nickname');
    });

    it('should NOT auto-detect when abstract wrapper has maxOccurs > 1', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <ns0:Dog><ns0:name>Rex</ns0:name><ns0:breed>Lab</ns0:breed></ns0:Dog>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const abstractAnimal = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractAnimal',
      );
      expect(abstractAnimal).toBeDefined();
      expect(abstractAnimal!.maxOccurs).not.toBe(1);
      expect(abstractAnimal!.selectedMemberQName).toBeUndefined();
    });

    it('should NOT auto-detect when element is inside xsl:if', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <xsl:if test="true()">
        <ns0:Nickname>test</ns0:Nickname>
      </xsl:if>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const abstractLabel = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel!.selectedMemberQName).toBeUndefined();
    });

    it('should NOT auto-detect when element is inside xsl:choose/xsl:when', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <xsl:choose>
        <xsl:when test="true()">
          <ns0:Nickname>test</ns0:Nickname>
        </xsl:when>
      </xsl:choose>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const abstractLabel = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel!.selectedMemberQName).toBeUndefined();
    });

    it('should skip when existing .kaoto metadata has substitution entry', () => {
      const nsMap = { ns0: NS_SUBSTITUTION };
      const def = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'FieldSubstitution.xsd': getFieldSubstitutionXsd() },
        undefined,
        undefined,
        undefined,
        [
          {
            schemaPath: '/ns0:Zoo/{abstract:1}',
            name: 'ns0:XsStringTag',
            originalName: 'ns0:AbstractLabel',
          },
        ],
      );
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd', {
        definition: def,
        namespaceMap: nsMap,
      });
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <ns0:Nickname>test</ns0:Nickname>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const abstractLabel = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel!.selectedMemberQName).toBeDefined();
      expect(abstractLabel!.selectedMemberQName!.getLocalPart()).toBe('XsStringTag');
    });

    it('should auto-detect direct substitution (InlineIntCount -> AbstractCount)', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <ns0:InlineIntCount>5</ns0:InlineIntCount>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const abstractCount = targetDoc.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractCount',
      );
      expect(abstractCount).toBeDefined();
      expect(abstractCount!.selectedMemberQName).toBeDefined();
      expect(abstractCount!.selectedMemberQName!.getLocalPart()).toBe('InlineIntCount');
    });
  });

  describe('choice field auto-detection', () => {
    it('should set selectedMemberIndex when element uniquely identifies a choice branch', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:Short>
        <ns0:id>123</ns0:id>
        <ns0:Webhook><ns0:url>http://example.com</ns0:url></ns0:Webhook>
      </ns0:Short>
    </ns0:Notification>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short');
      const choiceWrapper = short!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper).toBeDefined();
      expect(choiceWrapper!.selectedMemberIndex).toBeDefined();

      const webhookMember = choiceWrapper!.fields.find((f) => f.name === 'Webhook');
      expect(choiceWrapper!.selectedMemberIndex).toBe(choiceWrapper!.fields.indexOf(webhookMember!));

      const notifFieldItem = mappingTree.children[0] as FieldItem;
      const shortFieldItem = notifFieldItem.children.find(
        (c) => c instanceof FieldItem && c.field.name === 'Short',
      ) as FieldItem;
      const webhookFieldItem = shortFieldItem.children.find(
        (c) => c instanceof FieldItem && c.field.name === 'Webhook',
      ) as FieldItem;
      expect(webhookFieldItem.isUserCreated).toBe(true);

      const selections = targetDoc.definition.choiceSelections;
      expect(selections).toBeDefined();
      expect(selections!.length).toBeGreaterThanOrEqual(1);
    });

    it('should NOT auto-detect when element is inside xsl:if', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:Short>
        <xsl:if test="true()">
          <ns0:Webhook><ns0:url>http://example.com</ns0:url></ns0:Webhook>
        </xsl:if>
      </ns0:Short>
    </ns0:Notification>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short');
      const choiceWrapper = short!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper!.selectedMemberIndex).toBeUndefined();
    });

    it('should set selectedMemberIndex when a bare copy-of resolves to the choice member', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:Short>
        <xsl:copy-of select="/ns0:Notification/ns0:Short/ns0:Webhook"/>
      </ns0:Short>
    </ns0:Notification>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short');
      const choiceWrapper = short!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper).toBeDefined();
      const webhookMember = choiceWrapper!.fields.find((f) => f.name === 'Webhook');
      expect(choiceWrapper!.selectedMemberIndex).toBe(choiceWrapper!.fields.indexOf(webhookMember!));

      const notifFieldItem = mappingTree.children[0] as FieldItem;
      const shortFieldItem = notifFieldItem.children.find(
        (c) => c instanceof FieldItem && c.field.name === 'Short',
      ) as FieldItem;
      const copyOf = shortFieldItem.children.find((c) => c instanceof CopyOfSelector) as CopyOfSelector;
      expect(copyOf).toBeDefined();

      const selections = targetDoc.definition.choiceSelections;
      expect(selections).toBeDefined();
      expect(selections!.length).toBeGreaterThanOrEqual(1);
    });

    it('should NOT auto-detect when a bare copy-of resolving to the choice member is inside xsl:if', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:Short>
        <xsl:if test="true()">
          <xsl:copy-of select="/ns0:Notification/ns0:Short/ns0:Webhook"/>
        </xsl:if>
      </ns0:Short>
    </ns0:Notification>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short');
      const choiceWrapper = short!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper!.selectedMemberIndex).toBeUndefined();
    });
  });

  describe('nested choice + abstract auto-detection', () => {
    it('should auto-detect both choice and abstract selections for Email inside choice>abstract', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:Short>
        <ns0:id>123</ns0:id>
        <ns0:Email><ns0:content>hello</ns0:content><ns0:subject>test</ns0:subject></ns0:Email>
      </ns0:Short>
    </ns0:Notification>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);

      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short');
      const choiceWrapper = short!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper).toBeDefined();
      expect(choiceWrapper!.selectedMemberIndex).toBeDefined();

      const abstractWrapper = choiceWrapper!.fields.find((f) => f.wrapperKind === 'abstract');
      expect(abstractWrapper).toBeDefined();
      expect(abstractWrapper!.selectedMemberQName).toBeDefined();
      expect(abstractWrapper!.selectedMemberQName!.getLocalPart()).toBe('Email');

      expect(choiceWrapper!.selectedMemberIndex).toBe(choiceWrapper!.fields.indexOf(abstractWrapper!));
    });
  });

  describe('non-abstract substitution auto-detection (Phase A)', () => {
    it('should apply substitution when substitute element appears where head is expected', () => {
      const targetDoc = createTargetDoc(getNonAbstractSubstitutionXsd(), 'NonAbstractSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_NONABSTRACT },
        `    <ns0:Root>
      <ns0:SubElement><ns0:base>val</ns0:base><ns0:extra>x</ns0:extra></ns0:SubElement>
    </ns0:Root>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);

      const headField = targetDoc.fields[0].fields.find(
        (f) => f.originalField?.name === 'HeadElement' || f.name === 'SubElement',
      );
      expect(headField).toBeDefined();
      expect(headField!.name).toBe('SubElement');

      const subs = targetDoc.definition.fieldSubstitutions;
      expect(subs).toBeDefined();
      expect(subs!.some((s) => s.name.includes('SubElement'))).toBe(true);

      const rootItem = mappingTree.children[0] as FieldItem;
      const subItem = rootItem.children.find(
        (c) => c instanceof FieldItem && c.field.name === 'SubElement',
      ) as FieldItem;
      expect(subItem).toBeDefined();
      expect(subItem.isUserCreated).toBe(true);
    });
  });

  describe('empty element marking', () => {
    it('should mark FieldItems with no children as isUserCreated', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:id/>
    </ns0:Notification>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);
      const notifItem = mappingTree.children[0] as FieldItem;
      const idItem = notifItem.children.find((c) => c instanceof FieldItem && c.field.name === 'id') as FieldItem;
      expect(idItem).toBeDefined();
      expect(idItem.isUserCreated).toBe(true);
    });

    it('should NOT mark FieldItems that have children as isUserCreated', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:id><xsl:value-of select="'123'"/></ns0:id>
    </ns0:Notification>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);
      const notifItem = mappingTree.children[0] as FieldItem;
      const idItem = notifItem.children.find((c) => c instanceof FieldItem && c.field.name === 'id') as FieldItem;
      expect(idItem).toBeDefined();
      expect(idItem.isUserCreated).toBe(false);
    });
  });

  describe('condition checks', () => {
    it('hasConditionalWrapper should return false for FieldItem not in conditional', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:id>123</ns0:id>
    </ns0:Notification>`,
      );

      const mappingTree = new MappingTree(
        DocumentType.TARGET_BODY,
        BODY_DOCUMENT_ID,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const sourceParameterMap = new Map<string, IDocument>();
      MappingSerializerService.deserialize(xslt, targetDoc, mappingTree, sourceParameterMap);

      const notifItem = mappingTree.children[0] as FieldItem;
      const idItem = notifItem.children.find((c) => c instanceof FieldItem && c.field.name === 'id') as FieldItem;
      expect(WrapperAutoDetectionService.hasConditionalWrapper(idItem)).toBe(false);
    });

    it('hasConditionalWrapper should return true for FieldItem inside xsl:if', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <xsl:if test="true()">
        <ns0:id>123</ns0:id>
      </xsl:if>
    </ns0:Notification>`,
      );

      const mappingTree = new MappingTree(
        DocumentType.TARGET_BODY,
        BODY_DOCUMENT_ID,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const sourceParameterMap = new Map<string, IDocument>();
      MappingSerializerService.deserialize(xslt, targetDoc, mappingTree, sourceParameterMap);

      const notifItem = mappingTree.children[0] as FieldItem;
      const ifItem = notifItem.children[0];
      const idItem = ifItem.children.find((c) => c instanceof FieldItem && c.field.name === 'id') as FieldItem;
      expect(idItem).toBeDefined();
      expect(WrapperAutoDetectionService.hasConditionalWrapper(idItem)).toBe(true);
    });

    it('isUniqueInWrapper should return true for unique element in wrapper', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short');
      const choiceWrapper = short!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper).toBeDefined();
      const webhook = choiceWrapper!.fields.find((f) => f.name === 'Webhook');
      expect(webhook).toBeDefined();
      expect(WrapperAutoDetectionService.isUniqueInWrapper(webhook!, choiceWrapper!)).toBe(true);
    });
  });

  describe('choice auto-detection with SchemaTest.xsd', () => {
    it('should auto-detect choice selection from SchemaTest.xsd', () => {
      const targetDoc = createTargetDoc(getSchemaTestXsd(), 'SchemaTest.xsd');
      const xslt = makeXslt(
        { ns0: NS_SCHEMA_TEST },
        `    <ns0:Root>
      <ns0:person>
        <ns0:fax>123-456</ns0:fax>
      </ns0:person>
    </ns0:Root>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);

      const personField = targetDoc.fields[0].fields.find((f) => f.name === 'person');
      expect(personField).toBeDefined();
      const choiceWrapper = personField!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper).toBeDefined();
      expect(choiceWrapper!.maxOccurs).toBe(1);
      const faxMember = choiceWrapper!.fields.find((f) => f.name === 'fax');
      expect(faxMember).toBeDefined();
      expect(choiceWrapper!.selectedMemberIndex).toBe(choiceWrapper!.fields.indexOf(faxMember!));
    });

    it('should NOT auto-detect when the choice repeats', () => {
      const schema = getSchemaTestXsd().replace(
        '<xs:choice>\n        <xs:group ref="test:ContactGroup"/>',
        '<xs:choice maxOccurs="unbounded">\n        <xs:group ref="test:ContactGroup"/>',
      );
      const targetDoc = createTargetDoc(schema, 'SchemaTestUnbounded.xsd');
      const xslt = makeXslt(
        { ns0: NS_SCHEMA_TEST },
        `    <ns0:Root>
      <ns0:person>
        <ns0:fax>123-456</ns0:fax>
      </ns0:person>
    </ns0:Root>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);

      const personField = targetDoc.fields[0].fields.find((f) => f.name === 'person');
      const choiceWrapper = personField?.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper?.maxOccurs).toBe('unbounded');
      expect(choiceWrapper?.selectedMemberIndex).toBeUndefined();
    });
  });

  describe('post-deserialize integration', () => {
    it('should register detected prefixes on the mapping tree namespace map, not a detached copy', () => {
      const targetDoc = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      // The XSLT declares the substitution namespace under `custom`, so detection has to reuse
      // that prefix from the map restoreNamespaces rebuilt — the map serialization also uses.
      const xslt = makeXslt(
        { custom: NS_SUBSTITUTION },
        `    <custom:Zoo>
      <custom:Nickname>test</custom:Nickname>
    </custom:Zoo>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);

      expect(mappingTree.namespaceMap['custom']).toBe(NS_SUBSTITUTION);
      const substitutions = targetDoc.definition.fieldSubstitutions;
      expect(substitutions).toBeDefined();
      expect(substitutions!.length).toBeGreaterThanOrEqual(1);
      expect(substitutions![0].schemaPath).toContain('custom:');
    });
  });

  describe('choice metadata precedence', () => {
    it('should skip auto-detection when existing .kaoto metadata has choiceSelections entry', () => {
      const nsMap = { ns0: NS_CHOICE_ABSTRACT };
      const def = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'ChoiceWithAbstract.xsd': getChoiceWithAbstractXsd() },
        NOTIFICATION_ROOT,
        undefined,
        [{ schemaPath: '/ns0:Notification/ns0:Short/{choice:0}', selectedMemberIndex: 0 }],
      );
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        definition: def,
        namespaceMap: nsMap,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:Short>
        <ns0:id>123</ns0:id>
        <ns0:Webhook><ns0:url>http://example.com</ns0:url></ns0:Webhook>
      </ns0:Short>
    </ns0:Notification>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short');
      const choiceWrapper = short!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper).toBeDefined();
      expect(choiceWrapper!.selectedMemberIndex).toBe(0);
    });
  });

  describe('choice with xsl:choose wrapping', () => {
    it('should NOT auto-detect when element is inside xsl:choose/xsl:when', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const xslt = makeXslt(
        { ns0: NS_CHOICE_ABSTRACT },
        `    <ns0:Notification>
      <ns0:Short>
        <xsl:choose>
          <xsl:when test="true()">
            <ns0:Webhook><ns0:url>http://example.com</ns0:url></ns0:Webhook>
          </xsl:when>
        </xsl:choose>
      </ns0:Short>
    </ns0:Notification>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short');
      const choiceWrapper = short!.fields.find((f) => f.wrapperKind === 'choice');
      expect(choiceWrapper).toBeDefined();
      expect(choiceWrapper!.selectedMemberIndex).toBeUndefined();
    });
  });

  describe('ambiguous element detection', () => {
    it('isUniqueInWrapper should return false when element name appears in multiple wrapper children', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short')!;
      const choiceWrapper = short.fields.find((f) => f.wrapperKind === 'choice')!;
      const webhook = choiceWrapper.fields.find((f) => f.name === 'Webhook')!;
      const duplicate = new BaseField(choiceWrapper, targetDoc, 'Webhook');
      duplicate.namespaceURI = webhook.namespaceURI;
      choiceWrapper.fields.push(duplicate);

      expect(WrapperAutoDetectionService.isUniqueInWrapper(webhook, choiceWrapper)).toBe(false);

      choiceWrapper.fields.pop();
    });
  });

  describe('non-abstract substitution edge cases', () => {
    it('should NOT apply substitution when head field has maxOccurs > 1', () => {
      const schema = getNonAbstractSubstitutionXsd().replace(
        '<xs:element ref="HeadElement"/>',
        '<xs:element ref="HeadElement" maxOccurs="unbounded"/>',
      );
      const targetDoc = createTargetDoc(schema, 'NonAbstractUnbounded.xsd');
      const xslt = makeXslt(
        { ns0: NS_NONABSTRACT },
        `    <ns0:Root>
      <ns0:SubElement><ns0:base>val</ns0:base><ns0:extra>x</ns0:extra></ns0:SubElement>
    </ns0:Root>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc);

      const headField = targetDoc.fields[0].fields.find((f) => f.name === 'HeadElement');
      expect(headField).toBeDefined();
      expect(headField!.typeOverride).not.toBe(FieldOverrideVariant.SUBSTITUTION);
    });

    it('should NOT persist metadata for a substituted head field that repeats', () => {
      const schema = getNonAbstractSubstitutionXsd().replace(
        '<xs:element ref="HeadElement"/>',
        '<xs:element ref="HeadElement" maxOccurs="unbounded"/>',
      );
      const targetDoc = createTargetDoc(schema, 'NonAbstractUnboundedSubstituted.xsd');
      const rootField = targetDoc.fields[0];
      const substitution = FieldOverrideService.findSubstitutionGroupHead(rootField, 'SubElement', NS_NONABSTRACT);
      if (!substitution) throw new Error('SubElement is not in the HeadElement substitution group');
      DocumentUtilService.applySubstitutionToField(substitution.headField, substitution.info);
      const mappingTree = new MappingTree(
        DocumentType.TARGET_BODY,
        BODY_DOCUMENT_ID,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const rootItem = new FieldItem(mappingTree, rootField);
      mappingTree.children.push(rootItem);
      rootItem.children.push(new FieldItem(rootItem, substitution.headField));

      WrapperAutoDetectionService.autoDetectWrapperSelections(mappingTree, targetDoc, { ns0: NS_NONABSTRACT });

      expect(substitution.headField.typeOverride).toBe(FieldOverrideVariant.SUBSTITUTION);
      expect(substitution.headField.maxOccurs).toBe('unbounded');
      expect(targetDoc.definition.fieldSubstitutions ?? []).toHaveLength(0);
    });

    it('should substitute field but NOT persist metadata when inside xsl:if', () => {
      const targetDoc = createTargetDoc(getNonAbstractSubstitutionXsd(), 'NonAbstractConditional.xsd');
      const xslt = makeXslt(
        { ns0: NS_NONABSTRACT },
        `    <ns0:Root>
      <xsl:if test="true()">
        <ns0:SubElement><ns0:base>val</ns0:base><ns0:extra>x</ns0:extra></ns0:SubElement>
      </xsl:if>
    </ns0:Root>`,
      );

      const mappingTree = deserializeAndAutoDetect(xslt, targetDoc);

      const substitutedField = targetDoc.fields[0].fields.find((f) => f.name === 'SubElement');
      expect(substitutedField).toBeDefined();
      expect(substitutedField!.typeOverride).toBe(FieldOverrideVariant.SUBSTITUTION);

      expect(targetDoc.definition.fieldSubstitutions ?? []).toHaveLength(0);

      const rootItem = mappingTree.children[0] as FieldItem;
      const ifItem = rootItem.children[0];
      const subItem = ifItem.children.find((c) => c instanceof FieldItem && c.field.name === 'SubElement') as FieldItem;
      expect(subItem).toBeDefined();
      expect(subItem.isUserCreated).toBe(true);
    });
  });

  describe('persistence round-trip', () => {
    it('should preserve auto-detected abstract selection through metadata round-trip', () => {
      const targetDoc1 = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd');
      const xslt = makeXslt(
        { ns0: NS_SUBSTITUTION },
        `    <ns0:Zoo>
      <ns0:Nickname>test</ns0:Nickname>
    </ns0:Zoo>`,
      );

      deserializeAndAutoDetect(xslt, targetDoc1);

      const subs1 = targetDoc1.definition.fieldSubstitutions;
      expect(subs1).toBeDefined();
      expect(subs1!.length).toBeGreaterThanOrEqual(1);

      const def2 = new DocumentDefinition(
        DocumentType.TARGET_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        { 'FieldSubstitution.xsd': getFieldSubstitutionXsd() },
        undefined,
        undefined,
        undefined,
        [...subs1!],
      );
      const nsMap2 = { ns0: NS_SUBSTITUTION };
      const targetDoc2 = createTargetDoc(getFieldSubstitutionXsd(), 'FieldSubstitution.xsd', {
        definition: def2,
        namespaceMap: nsMap2,
      });

      deserializeAndAutoDetect(xslt, targetDoc2);

      const abstractLabel2 = targetDoc2.fields[0].fields.find(
        (f) => f.wrapperKind === 'abstract' && f.name === 'AbstractLabel',
      );
      expect(abstractLabel2).toBeDefined();
      expect(abstractLabel2!.selectedMemberQName).toBeDefined();
      expect(abstractLabel2!.selectedMemberQName!.getLocalPart()).toBe('Nickname');
    });
  });

  describe('FieldItem.clone() preserves isUserCreated', () => {
    it('should copy isUserCreated=true via clone()', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const mappingTree = new MappingTree(
        DocumentType.TARGET_BODY,
        BODY_DOCUMENT_ID,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short')!;
      const field = short.fields.find((f) => f.name === 'id')!;
      const fi = new FieldItem(mappingTree, field);
      fi.isUserCreated = true;
      const cloned = fi.clone();
      expect((cloned as FieldItem).isUserCreated).toBe(true);
    });

    it('should copy isUserCreated=false (default) via clone()', () => {
      const targetDoc = createTargetDoc(getChoiceWithAbstractXsd(), 'ChoiceWithAbstract.xsd', {
        rootElementChoice: NOTIFICATION_ROOT,
      });
      const mappingTree = new MappingTree(
        DocumentType.TARGET_BODY,
        BODY_DOCUMENT_ID,
        DocumentDefinitionType.XML_SCHEMA,
      );
      const short = targetDoc.fields[0].fields.find((f) => f.name === 'Short')!;
      const field = short.fields.find((f) => f.name === 'id')!;
      const fi = new FieldItem(mappingTree, field);
      const cloned = fi.clone();
      expect((cloned as FieldItem).isUserCreated).toBe(false);
    });
  });

  describe('optional guard shape rules', () => {
    const NOTE_PATH = '/ns0:ShipOrder/Item/Note';
    let tree: MappingTree;
    let targetField: IField;
    let requiredTargetField: IField;

    beforeEach(() => {
      tree = new MappingTree(DocumentType.TARGET_BODY, 'ShipOrder', DocumentDefinitionType.XML_SCHEMA);
      const targetDoc = TestUtil.createTargetOrderDoc();
      targetField = targetDoc.fields[0].fields[3].fields[1]; // Item/Note — minOccurs="0" in the schema
      requiredTargetField = targetDoc.fields[0].fields[1];
    });

    function buildSimpleGuard(expression: string, field: IField = targetField): IfItem {
      const ifItem = new IfItem(tree);
      ifItem.expression = expression;
      const fieldItem = new FieldItem(ifItem, field);
      const selector = new ValueOfSelector(fieldItem);
      selector.expression = expression;
      fieldItem.children.push(selector);
      ifItem.children.push(fieldItem);
      return ifItem;
    }

    describe('shouldWrapWithOptionalGuard()', () => {
      const LOOP_NOTE_PATH = 'Note';
      let sourceDoc: IDocument;
      let sourceField: IField;
      let fieldItem: FieldItem;

      beforeEach(() => {
        sourceDoc = TestUtil.createSourceOrderDoc();
        sourceField = sourceDoc.fields[0].fields[3].fields[1]; // Item/Note
        const forEach = new ForEachItem(tree);
        forEach.expression = '/ns0:ShipOrder/Item';
        tree.children.push(forEach);
        fieldItem = new FieldItem(forEach, targetField);
        forEach.children.push(fieldItem);
      });

      function mapFrom(expression: string, item: FieldItem = fieldItem) {
        const selector = new ValueOfSelector(item);
        selector.expression = expression;
        item.children.push(selector);
      }

      it('should return true for a sole selector holding a bare path', () => {
        mapFrom(LOOP_NOTE_PATH);
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, sourceField, false)).toBe(true);
      });

      it('should return true for a copy-of selector despite its /node() suffix', () => {
        const selector = new CopyOfSelector(fieldItem);
        selector.expression = `${LOOP_NOTE_PATH}/node()`;
        fieldItem.children.push(selector);
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, sourceField, false)).toBe(true);
      });

      it('should return false for a bare copy-of when its field already had mapping content', () => {
        // A copy-of standing for Item/Note on the loop's element, with the field's own item gone.
        const copyOf = new CopyOfSelector(fieldItem.parent);
        copyOf.expression = LOOP_NOTE_PATH;
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(copyOf, sourceField, true)).toBe(false);
      });

      it('should return false when the selector already carries another source', () => {
        mapFrom(`Title, ${LOOP_NOTE_PATH}`);
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, sourceField, false)).toBe(false);
      });

      it('should return false when the selector is not a bare path', () => {
        mapFrom(`concat(${LOOP_NOTE_PATH}, "!")`);
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, sourceField, false)).toBe(false);
      });

      it('should return false when the field is already wrapped by an IfItem', () => {
        mapFrom(LOOP_NOTE_PATH);
        fieldItem.parent = new IfItem(tree);
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, sourceField, false)).toBe(false);
      });

      it('should return false when the target field is required', () => {
        const requiredItem = new FieldItem(tree, requiredTargetField);
        mapFrom(LOOP_NOTE_PATH, requiredItem);
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(requiredItem, sourceField, false)).toBe(false);
      });

      it('should return false when the source field is required', () => {
        const requiredSource = sourceDoc.fields[0].fields[1];
        mapFrom('/ns0:ShipOrder/ns0:OrderPerson');
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, requiredSource, false)).toBe(false);
      });

      it('should return false when the source path goes through a collection the field does not iterate', () => {
        const unloopedItem = new FieldItem(tree, targetField);
        tree.children.push(unloopedItem);
        mapFrom(NOTE_PATH, unloopedItem);
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(unloopedItem, sourceField, false)).toBe(false);
      });

      it('should return false for a PrimitiveDocument source, even though its minOccurs defaults to 0', () => {
        mapFrom(LOOP_NOTE_PATH);
        const primitiveDoc = new PrimitiveDocument(
          new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.Primitive, 'Body'),
        );
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, primitiveDoc, false)).toBe(false);
      });

      it('should return false when the field has no children yet', () => {
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, sourceField, false)).toBe(false);
      });

      it('should return true for recursive children on a previously unmapped field', () => {
        fieldItem.children.push(new FieldItem(fieldItem, targetField));
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, sourceField, false)).toBe(true);
      });

      it('should return false for recursive children when the container already carried a mapping', () => {
        fieldItem.children.push(new FieldItem(fieldItem, targetField));
        expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(fieldItem, sourceField, true)).toBe(false);
      });
    });

    describe('getHiddenGuardSelector()', () => {
      function mapField(field: IField, expression: string): FieldItem {
        const fieldItem = new FieldItem(tree, field);
        const selector = new ValueOfSelector(fieldItem);
        selector.expression = expression;
        fieldItem.children.push(selector);
        return fieldItem;
      }

      it('should return the sole selector of an optional field mapped by a bare path', () => {
        const fieldItem = mapField(targetField, NOTE_PATH);
        expect(WrapperAutoDetectionService.getHiddenGuardSelector(fieldItem)).toBe(fieldItem.children[0]);
      });

      it('should return undefined for a field that is already under an IfItem', () => {
        const ifItem = buildSimpleGuard(NOTE_PATH);
        expect(WrapperAutoDetectionService.getHiddenGuardSelector(ifItem.children[0] as FieldItem)).toBeUndefined();
      });

      it('should return undefined for a required target field', () => {
        const fieldItem = mapField(requiredTargetField, '/ns0:ShipOrder/ns0:OrderPerson');
        expect(WrapperAutoDetectionService.getHiddenGuardSelector(fieldItem)).toBeUndefined();
      });
    });

    describe('isOptionalSourcePath()', () => {
      let sourceDoc: IDocument;
      let itemSource: IField;
      let noteSource: IField;
      let itemContext: PathExpression;

      const findChild = (parent: IField, name: string): IField => {
        const child = parent.fields.find((field) => field.name === name);
        if (!child) throw new Error(`${parent.name} has no field ${name}`);
        return child;
      };

      const parsePath = (expression: string, contextPath?: PathExpression): PathExpression => {
        const [path] = XPathService.extractReferencedFieldPaths(expression, contextPath);
        return path;
      };

      beforeEach(() => {
        sourceDoc = TestUtil.createSourceOrderDoc();
        itemSource = sourceDoc.fields[0].fields[3];
        noteSource = itemSource.fields[1];
        itemContext = XPathService.toPathExpression({}, itemSource);
      });

      it('should follow the source schema and never treat a PrimitiveDocument as optional', () => {
        const orderPersonSource = sourceDoc.fields[0].fields[1];
        const primitiveDoc = new PrimitiveDocument(
          new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.Primitive, 'Body'),
        );

        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(
            noteSource,
            XPathService.toPathExpression({}, noteSource, itemContext),
          ),
        ).toBe(true);
        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(
            orderPersonSource,
            XPathService.toPathExpression({}, orderPersonSource),
          ),
        ).toBe(false);
        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(
            primitiveDoc,
            XPathService.toPathExpression({}, primitiveDoc),
          ),
        ).toBe(false);
      });

      it('should not treat a path through a wildcard as optional', () => {
        const shipToSource = findChild(sourceDoc.fields[0], 'ShipTo');
        shipToSource.minOccurs = 0;
        const wildcardContext = parsePath('/ns0:ShipOrder/ShipTo/*');

        // `Name` under `ShipTo/*` resolves to the optional, non-repeating ShipTo, but selects several nodes.
        expect(WrapperAutoDetectionService.isOptionalSourcePath(shipToSource, parsePath('Name', wildcardContext))).toBe(
          false,
        );
      });

      it('should evaluate a relative path from its context and an absolute path from the document root', () => {
        expect(WrapperAutoDetectionService.isOptionalSourcePath(noteSource, parsePath('Note', itemContext))).toBe(true);
        expect(WrapperAutoDetectionService.isOptionalSourcePath(noteSource, parsePath('./Note', itemContext))).toBe(
          true,
        );
        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(
            noteSource,
            parsePath('/ns0:ShipOrder/Item/Note', itemContext),
          ),
        ).toBe(false);
      });

      it('should reject a path whose leading parent steps lead back into a collection', () => {
        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(noteSource, parsePath('../Item/Note', itemContext)),
        ).toBe(false);
      });

      it('should reject a path that climbs with a parent step after a child step', () => {
        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(noteSource, parsePath('Note/../Note', itemContext)),
        ).toBe(false);
      });

      it('should reject a path that selects an ancestor of the context, which always exists', () => {
        const shipOrderSource = sourceDoc.fields[0];
        shipOrderSource.minOccurs = 0;

        expect(WrapperAutoDetectionService.isOptionalSourcePath(shipOrderSource, parsePath('..', itemContext))).toBe(
          false,
        );
      });

      it('should reject a repeating source field', () => {
        itemSource.minOccurs = 0;

        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(itemSource, XPathService.toPathExpression({}, itemSource)),
        ).toBe(false);
      });

      it('should treat a member of a choice as repeating exactly when the choice repeats', () => {
        const testDocument = createTargetDoc(getTestDocumentXsd(), 'TestDocument.xsd').fields[0];
        const singleChoiceWrapper = findChild(testDocument, 'ChoiceElement').fields[0];
        const choiceMember = findChild(singleChoiceWrapper, 'Choice1');
        choiceMember.minOccurs = 0;
        const collectionChoice = findChild(testDocument, 'CollectionChoiceElement');
        const collectionChoiceWrapper = collectionChoice.fields[0];
        const emailField = findChild(collectionChoiceWrapper, 'Email');
        emailField.minOccurs = 0;
        const choiceContext = XPathService.toPathExpression({}, collectionChoice);

        expect(singleChoiceWrapper.wrapperKind).toBe('choice');
        expect(collectionChoiceWrapper.wrapperKind).toBe('choice');
        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(
            choiceMember,
            XPathService.toPathExpression({}, choiceMember),
          ),
        ).toBe(true);
        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(
            emailField,
            XPathService.toPathExpression({}, emailField, choiceContext),
          ),
        ).toBe(false);
      });

      it('should reject a JSON array item field outside a for-each over the array', () => {
        const cartDoc = TestUtil.createParamOrderDoc('cart', DocumentDefinitionType.JSON_SCHEMA, getCartJsonSchema());
        const cartItem = cartDoc.fields[0].fields[0];
        const cartNote = cartItem.fields.find((field) => field instanceof JsonSchemaField && field.key === 'Note');
        if (!cartNote) throw new Error('The JSON cart item has no Note');
        const cartItemContext = XPathService.toPathExpression({}, cartItem);

        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(cartNote, XPathService.toPathExpression({}, cartNote)),
        ).toBe(false);
        expect(
          WrapperAutoDetectionService.isOptionalSourcePath(
            cartNote,
            XPathService.toPathExpression({}, cartNote, cartItemContext),
          ),
        ).toBe(true);
      });
    });

    describe('matchSimpleOptionalGuard()', () => {
      it('should match a simple value-of guard on an optional field', () => {
        const ifItem = buildSimpleGuard(NOTE_PATH);
        const matched = WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem);
        expect(matched).toBe(ifItem.children[0]);
      });

      it('should strip the /node() suffix before comparing', () => {
        const ifItem = new IfItem(tree);
        ifItem.expression = NOTE_PATH;
        const fieldItem = new FieldItem(ifItem, targetField);
        const selector = new CopyOfSelector(fieldItem);
        selector.expression = `${NOTE_PATH}/node()`;
        fieldItem.children.push(selector);
        ifItem.children.push(fieldItem);

        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBe(fieldItem);
      });

      it('should return undefined when the IfItem does not have exactly one child', () => {
        const ifItem = buildSimpleGuard(NOTE_PATH);
        ifItem.children.push(new FieldItem(ifItem, targetField));
        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBeUndefined();
      });

      it('should return undefined when the sole child is not a FieldItem', () => {
        const ifItem = new IfItem(tree);
        ifItem.expression = NOTE_PATH;
        ifItem.children.push(new ValueOfSelector(ifItem));
        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBeUndefined();
      });

      it('should return undefined when the target field is required', () => {
        const ifItem = buildSimpleGuard('/ns0:ShipOrder/ns0:OrderPerson', requiredTargetField);
        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBeUndefined();
      });

      it('should return undefined when the test expression is not a simple path', () => {
        const ifItem = buildSimpleGuard(`${NOTE_PATH} != ''`);
        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBeUndefined();
      });

      it('should return undefined when the field has recursive children instead of a sole selector', () => {
        const ifItem = new IfItem(tree);
        ifItem.expression = NOTE_PATH;
        const fieldItem = new FieldItem(ifItem, targetField);
        fieldItem.children.push(new FieldItem(fieldItem, targetField));
        ifItem.children.push(fieldItem);
        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBeUndefined();
      });

      it('should return undefined when the selector expression does not match the test expression', () => {
        const ifItem = new IfItem(tree);
        ifItem.expression = NOTE_PATH;
        const fieldItem = new FieldItem(ifItem, targetField);
        const selector = new ValueOfSelector(fieldItem);
        selector.expression = `concat(${NOTE_PATH}, "!")`;
        fieldItem.children.push(selector);
        ifItem.children.push(fieldItem);
        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBeUndefined();
      });

      it('should match a candidate test without writing it to the IfItem', () => {
        const ifItem = buildSimpleGuard(NOTE_PATH);
        ifItem.expression = '/ns0:ShipOrder/Item/Title';

        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBeUndefined();
        expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem, NOTE_PATH)).toBe(ifItem.children[0]);
        expect(ifItem.expression).toBe('/ns0:ShipOrder/Item/Title');
      });
    });

    describe('fields under wrappers that carry the bound', () => {
      const POC_NAMESPACE_MAP = { ns0: 'io.kaoto.datamapper.poc.test' };
      const wrapperDoc = (documentType: DocumentType, fileName: string, xsd: string) =>
        parseXsdDocument(documentType, fileName, xsd);
      const abstractDoc = (documentType: DocumentType) =>
        wrapperDoc(documentType, 'ChoiceRepeatingAbstract.xsd', getChoiceRepeatingAbstractXsd());
      const optionalDoc = (documentType: DocumentType) =>
        wrapperDoc(documentType, 'OptionalWrapperMembers.xsd', getOptionalWrapperMembersXsd());
      const absolutePath = (field: IField): PathExpression => XPathService.toPathExpression(POC_NAMESPACE_MAP, field);

      describe('isOptionalSourcePath()', () => {
        type DocKey = 'abstract' | 'optional';
        const sourceOf = (docKey: DocKey) =>
          docKey === 'abstract' ? abstractDoc(DocumentType.SOURCE_BODY) : optionalDoc(DocumentType.SOURCE_BODY);

        it.each<[string, DocKey, string, string]>([
          ['a required member of a choice with two or more alternatives', 'abstract', 'SequenceInSingleChoice', 'Key'],
          ['a member of a non-repeating optional choice', 'optional', 'OptionalChoice', 'Required'],
          ['a member of a non-repeating optional sequence alternative', 'optional', 'OptionalSequence', 'A'],
          ['the only alternative of a non-repeating optional choice', 'optional', 'OptionalOnlyChoice', 'Only'],
          ['a member of a substitution group with two members', 'optional', 'RequiredAbstract', 'Apple'],
          [
            'the single member of a substitution group under an optional reference',
            'optional',
            'OptionalOneMemberAbstract',
            'Carrot',
          ],
          ['a member of a substitution group under an optional reference', 'abstract', 'OptionalAbstract', 'Dog'],
        ])('should treat %s as optional', (_description, docKey, containerName, memberName) => {
          const member = findField(findField(sourceOf(docKey), containerName), memberName);

          expect(WrapperAutoDetectionService.isOptionalSourcePath(member, absolutePath(member))).toBe(true);
        });

        it.each<[string, DocKey, string, string]>([
          ['the only alternative of a required choice', 'optional', 'SingleAlternativeChoice', 'Only'],
          [
            'a member of a repeating optional choice, which is a collection',
            'abstract',
            'RequiredMemberInOptionalChoice',
            'Required',
          ],
          [
            'a member of a repeating abstract wrapper with a single required member',
            'abstract',
            'SingleMemberAbstract',
            'Tree',
          ],
          ['a member of a repeating abstract wrapper under a choice', 'abstract', 'AbstractInChoice', 'Cat'],
          ['a member of an abstract wrapper that repeats', 'abstract', 'BoundedAbstract', 'Dog'],
        ])('should not treat %s as optional', (_description, docKey, containerName, memberName) => {
          const member = findField(findField(sourceOf(docKey), containerName), memberName);

          expect(WrapperAutoDetectionService.isOptionalSourcePath(member, absolutePath(member))).toBe(false);
        });

        it('should not treat the element that holds a choice as optional', () => {
          const container = findField(abstractDoc(DocumentType.SOURCE_BODY), 'SequenceInSingleChoice');

          expect(WrapperAutoDetectionService.isOptionalSourcePath(container, absolutePath(container))).toBe(false);
        });

        it('should give the same answer whichever alternative of the choice is selected', () => {
          const doc = abstractDoc(DocumentType.SOURCE_BODY);
          const container = findField(doc, 'SequenceInSingleChoice');
          const choice = findField(container, '__choice__');
          const key = findField(container, 'Key');
          const answers: boolean[] = [];

          answers.push(WrapperAutoDetectionService.isOptionalSourcePath(key, absolutePath(key)));
          WrapperSelectionService.setChoiceSelection(doc, choice, 1, POC_NAMESPACE_MAP);
          answers.push(WrapperAutoDetectionService.isOptionalSourcePath(key, absolutePath(key)));
          WrapperSelectionService.setChoiceSelection(doc, choice, 0, POC_NAMESPACE_MAP);
          answers.push(WrapperAutoDetectionService.isOptionalSourcePath(key, absolutePath(key)));

          expect(answers).toEqual([true, true, true]);
        });
      });

      describe('target predicates', () => {
        function targetsOf(documentType: DocumentType) {
          return {
            abstract: abstractDoc(documentType),
            optional: optionalDoc(documentType),
          };
        }

        function mapField(field: IField, expression: string): FieldItem {
          const fieldItem = new FieldItem(tree, field);
          const selector = new ValueOfSelector(fieldItem);
          selector.expression = expression;
          fieldItem.children.push(selector);
          return fieldItem;
        }

        const accepted: [string, 'abstract' | 'optional', string, string][] = [
          ['a member of a non-repeating optional choice', 'optional', 'OptionalChoice', 'Required'],
          ['a member of a sequence alternative with a minOccurs of 0', 'optional', 'OptionalSequence', 'A'],
          ['the only alternative of an optional choice', 'optional', 'OptionalOnlyChoice', 'Only'],
          [
            'the single member of a substitution group under an optional reference',
            'optional',
            'OptionalOneMemberAbstract',
            'Carrot',
          ],
          ['a member of a repeating optional choice', 'abstract', 'RequiredMemberInOptionalChoice', 'Required'],
          ['an optional member of a required choice', 'abstract', 'OptionalMemberInRequiredChoice', 'Optional'],
          ['a member under an optional reference to an abstract head', 'abstract', 'OptionalAbstract', 'Dog'],
        ];
        const rejected: [string, 'abstract' | 'optional', string, string][] = [
          ['a required member of a choice with two alternatives', 'abstract', 'SequenceInSingleChoice', 'Key'],
          ['the only alternative of a required choice', 'optional', 'SingleAlternativeChoice', 'Only'],
          ['a member of a required substitution group', 'optional', 'RequiredAbstract', 'Apple'],
        ];

        it.each(accepted)(
          'getHiddenGuardSelector should accept %s',
          (_description, docKey, containerName, memberName) => {
            const field = findField(findField(targetsOf(DocumentType.TARGET_BODY)[docKey], containerName), memberName);
            const fieldItem = mapField(field, NOTE_PATH);

            expect(WrapperAutoDetectionService.getHiddenGuardSelector(fieldItem)).toBe(fieldItem.children[0]);
          },
        );

        it.each(rejected)(
          'getHiddenGuardSelector should reject %s',
          (_description, docKey, containerName, memberName) => {
            const field = findField(findField(targetsOf(DocumentType.TARGET_BODY)[docKey], containerName), memberName);

            expect(WrapperAutoDetectionService.getHiddenGuardSelector(mapField(field, NOTE_PATH))).toBeUndefined();
          },
        );

        it.each(accepted)(
          'matchSimpleOptionalGuard should accept %s',
          (_description, docKey, containerName, memberName) => {
            const field = findField(findField(targetsOf(DocumentType.TARGET_BODY)[docKey], containerName), memberName);
            const ifItem = buildSimpleGuard(NOTE_PATH, field);

            expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBe(ifItem.children[0]);
          },
        );

        it.each(rejected)(
          'matchSimpleOptionalGuard should reject %s',
          (_description, docKey, containerName, memberName) => {
            const field = findField(findField(targetsOf(DocumentType.TARGET_BODY)[docKey], containerName), memberName);

            expect(
              WrapperAutoDetectionService.matchSimpleOptionalGuard(buildSimpleGuard(NOTE_PATH, field)),
            ).toBeUndefined();
          },
        );

        describe('a bare copy-of', () => {
          const MEMBER_PATH = '/ns0:Root/ns0:OptionalChoice/ns0:Required';
          const UNRESOLVED_PATH = '/ns0:Root/ns0:OptionalChoice/ns0:Missing';

          function copyOfUnderOptionalChoice(expression: string): CopyOfSelector {
            tree.namespaceMap = POC_NAMESPACE_MAP;
            const document = optionalDoc(DocumentType.TARGET_BODY);
            const rootItem = new FieldItem(tree, document.fields[0]);
            tree.children.push(rootItem);
            const choiceItem = new FieldItem(rootItem, findField(document, 'OptionalChoice'));
            rootItem.children.push(choiceItem);
            const copyOf = new CopyOfSelector(choiceItem);
            copyOf.expression = expression;
            choiceItem.children.push(copyOf);
            return copyOf;
          }

          function guardAround(copyOf: CopyOfSelector): IfItem {
            const ifItem = new IfItem(copyOf.parent);
            ifItem.expression = copyOf.expression;
            ifItem.children.push(copyOf);
            copyOf.parent = ifItem;
            return ifItem;
          }

          it('should be guarded when it is 1-to-1 with a member of an optional choice', () => {
            const copyOf = copyOfUnderOptionalChoice(MEMBER_PATH);
            expect(CopyOfPlacementService.getInlineField(copyOf)?.name).toBe('Required');

            expect(WrapperAutoDetectionService.getHiddenGuardSelector(copyOf)).toBe(copyOf);
            expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(guardAround(copyOf))).toBe(copyOf);
          });

          it('should not match a guard whose test is not the path the copy-of selects', () => {
            const copyOf = copyOfUnderOptionalChoice(MEMBER_PATH);
            const ifItem = guardAround(copyOf);
            ifItem.expression = '/ns0:Root/ns0:OptionalSequence/ns0:A';

            expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(ifItem)).toBeUndefined();
          });

          it('should not match a guard whose test is not a simple path', () => {
            const path = `${MEMBER_PATH}[. != '']`;
            const copyOf = copyOfUnderOptionalChoice(path);

            expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(guardAround(copyOf))).toBeUndefined();
          });

          it('should not be guarded when it names no field, as before', () => {
            const copyOf = copyOfUnderOptionalChoice(UNRESOLVED_PATH);
            expect(CopyOfPlacementService.getInlineField(copyOf)).toBeUndefined();

            expect(WrapperAutoDetectionService.getHiddenGuardSelector(copyOf)).toBeUndefined();
            expect(WrapperAutoDetectionService.matchSimpleOptionalGuard(guardAround(copyOf))).toBeUndefined();
          });
        });

        describe('shouldWrapWithOptionalGuard()', () => {
          let sourceField: IField;
          let forEach: ForEachItem;

          beforeEach(() => {
            sourceField = TestUtil.createSourceOrderDoc().fields[0].fields[3].fields[1]; // Item/Note, optional
            forEach = new ForEachItem(tree);
            forEach.expression = '/ns0:ShipOrder/Item';
            tree.children.push(forEach);
          });

          function mapInLoop(field: IField): FieldItem {
            const fieldItem = new FieldItem(forEach, field);
            forEach.children.push(fieldItem);
            const selector = new ValueOfSelector(fieldItem);
            selector.expression = 'Note';
            fieldItem.children.push(selector);
            return fieldItem;
          }

          it('should wrap a required member of a non-repeating optional choice', () => {
            const field = findField(findField(optionalDoc(DocumentType.TARGET_BODY), 'OptionalChoice'), 'Required');

            expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(mapInLoop(field), sourceField, false)).toBe(
              true,
            );
          });

          it('should wrap a member of a sequence alternative with a minOccurs of 0', () => {
            const field = findField(findField(optionalDoc(DocumentType.TARGET_BODY), 'OptionalSequence'), 'A');

            expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(mapInLoop(field), sourceField, false)).toBe(
              true,
            );
          });

          it('should not wrap a required member of a choice with two or more alternatives', () => {
            const field = findField(findField(abstractDoc(DocumentType.TARGET_BODY), 'SequenceInSingleChoice'), 'Key');

            expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(mapInLoop(field), sourceField, false)).toBe(
              false,
            );
          });

          it('should not wrap the only alternative of a required choice', () => {
            const field = findField(
              findField(optionalDoc(DocumentType.TARGET_BODY), 'SingleAlternativeChoice'),
              'Only',
            );

            expect(WrapperAutoDetectionService.shouldWrapWithOptionalGuard(mapInLoop(field), sourceField, false)).toBe(
              false,
            );
          });
        });
      });
    });
  });
});
