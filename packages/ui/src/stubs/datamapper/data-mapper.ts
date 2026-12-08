import fs from 'node:fs';
import path from 'node:path';

import { parse } from 'yaml';

import {
  BaseDocument,
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentType,
  IDocument,
  PrimitiveDocument,
  RootElementOption,
} from '../../models/datamapper/document';
import { IFieldSubstitution, IFieldTypeOverride } from '../../models/datamapper/metadata';
import { JsonSchemaDocumentService } from '../../services/document/json-schema/json-schema-document.service';
import { XmlSchemaDocumentService } from '../../services/document/xml-schema/xml-schema-document.service';
import { DATAMAPPER_ID_PREFIX, XSLT_COMPONENT_NAME } from '../../utils';

export const datamapperRouteDefinitionStub = parse(`
  from:
    id: from-8888
    uri: direct:start
    parameters: {}
    steps:
      - step:
          id: ${DATAMAPPER_ID_PREFIX}-1234
          steps:
            - to:
                uri: ${XSLT_COMPONENT_NAME}:transform.xsl`);

export const twoDataMapperRouteDefinitionStub = parse(`
  from:
    id: from-8888
    uri: direct:start
    parameters: {}
    steps:
      - step:
          id: ${DATAMAPPER_ID_PREFIX}-1234
          steps:
            - to:
                uri: ${XSLT_COMPONENT_NAME}:transform-1.xsl
      - step:
          id: ${DATAMAPPER_ID_PREFIX}-5678
          steps:
            - to:
                uri: ${XSLT_COMPONENT_NAME}:transform-2.xsl`);

const fileCache = new Map<string, string>();
function readStubFile(relativePath: string): string {
  if (!fileCache.has(relativePath)) {
    fileCache.set(relativePath, fs.readFileSync(path.resolve(__dirname, relativePath)).toString());
  }
  return fileCache.get(relativePath)!;
}

/**
 * Reads a stub file below `./xml/`, for stub sets that are spread over several files.
 */
export function getXmlStubFile(relativePath: string): string {
  return readStubFile(`./xml/${relativePath}`);
}

export function getCopyOfSequenceOrderXsd(): string {
  return readStubFile('./xml/CopyOfSequenceOrder.xsd');
}
export function getChoiceRepeatingAbstractXsd(): string {
  return readStubFile('./xml/ChoiceRepeatingAbstract.xsd');
}
export function getOptionalWrapperMembersXsd(): string {
  return readStubFile('./xml/OptionalWrapperMembers.xsd');
}
export function getChoiceRepeatingAbstractCatXslt(): string {
  return readStubFile('./xml/ChoiceRepeatingAbstractCat.xsl');
}
export function getChoiceRepeatingMemberXsd(): string {
  return readStubFile('./xml/ChoiceRepeatingMember.xsd');
}
export function getChoiceRepeatingContainerMemberXsd(): string {
  return readStubFile('./xml/ChoiceRepeatingContainerMember.xsd');
}
export function getShipOrderXsd(): string {
  return readStubFile('./xml/ShipOrder.xsd');
}
export function getShipOrderSingleItemXsd(): string {
  return readStubFile('./xml/ShipOrderSingleItem.xsd');
}
export function getAttributesAroundWrappersXsd(): string {
  return readStubFile('./xml/AttributesAroundWrappers.xsd');
}
export function getCartXsd(): string {
  return readStubFile('./xml/Cart.xsd');
}
export function getCrossSchemaBaseTypesXsd(): string {
  return readStubFile('./xml/CrossSchemaBaseTypes.xsd');
}
export function getCrossSchemaDerivedTypesXsd(): string {
  return readStubFile('./xml/CrossSchemaDerivedTypes.xsd');
}
export function getTestDocumentXsd(): string {
  return readStubFile('./xml/TestDocument.xsd');
}
export function getNoTopElementXsd(): string {
  return readStubFile('./xml/NoTopElement.xsd');
}
export function getNamedTypesXsd(): string {
  return readStubFile('./xml/NamedTypes.xsd');
}
export function getCamelSpringXsd(): string {
  return readStubFile('./xml/camel-spring.xsd');
}
export function getMultipleElementsXsd(): string {
  return readStubFile('./xml/MultipleElements.xsd');
}
export function getCartToShipOrderXslt(): string {
  return readStubFile('./xml/CartToShipOrder.xsl');
}
export function getCartToShipOrderOptionalGuardsXslt(): string {
  return readStubFile('./xml/CartToShipOrderOptionalGuards.xsl');
}
export function getShipOrderToShipOrderXslt(): string {
  return readStubFile('./xml/ShipOrderToShipOrder.xsl');
}
export function getShipOrderInstructionOrderXslt(): string {
  return readStubFile('./xml/ShipOrderInstructionOrder.xsl');
}
export function getShipOrderAttributeCopyOfXslt(): string {
  return readStubFile('./xml/ShipOrderAttributeCopyOf.xsl');
}
export function getShipOrderLeapfrogOrderXslt(): string {
  return readStubFile('./xml/ShipOrderLeapfrogOrder.xsl');
}
export function getShipOrderValueOfInContainerXslt(): string {
  return readStubFile('./xml/ShipOrderValueOfInContainer.xsl');
}
export function getShipOrderXsdPrefixXslt(): string {
  return readStubFile('./xml/ShipOrderXsdPrefix.xsl');
}
export function getConditionalMappingsToShipOrderXslt(): string {
  return readStubFile('./xml/ConditionalMappingsToShipOrder.xsl');
}
export function getShipOrderToShipOrderInvalidForEachXslt(): string {
  return readStubFile('./xml/ShipOrderToShipOrderInvalidForEach.xsl');
}
export function getShipOrderEmptyFirstLineXsd(): string {
  return readStubFile('./xml/ShipOrderEmptyFirstLine.xsd');
}
export function getShipOrderToShipOrderMultipleForEachXslt(): string {
  return readStubFile('./xml/ShipOrderToShipOrderMultipleForEach.xsl');
}
export function getForEachGroupToShipOrderXslt(): string {
  return readStubFile('./xml/ForEachGroupToShipOrder.xsl');
}
export function getForEachGroupStartingWithToShipOrderXslt(): string {
  return readStubFile('./xml/ForEachGroupStartingWithToShipOrder.xsl');
}
export function getForEachGroupEndingWithToShipOrderXslt(): string {
  return readStubFile('./xml/ForEachGroupEndingWithToShipOrder.xsl');
}
export function getForEachSortToShipOrderXslt(): string {
  return readStubFile('./xml/ForEachSortToShipOrder.xsl');
}
export function getShipOrderToShipOrderCollectionIndexXslt(): string {
  return readStubFile('./xml/ShipOrderToShipOrderCollectionIndex.xsl');
}
export function getNestedConditionalsToShipOrderXslt(): string {
  return readStubFile('./xml/NestedConditionalsToShipOrder.xsl');
}
export function getShipOrderToShipOrderOptionalNoteXslt(): string {
  return readStubFile('./xml/ShipOrderToShipOrderOptionalNote.xsl');
}
export function getShipOrderToShipOrderConditionalNoteXslt(): string {
  return readStubFile('./xml/ShipOrderToShipOrderConditionalNote.xsl');
}
export function getShipOrderWithCurrentXslt(): string {
  return readStubFile('./xml/ShipOrderWithCurrent.xsl');
}
export function getX12837PDfdlXsd(): string {
  return readStubFile('./xml/X12-837P.dfdl.xsd');
}
export function getMessage837Xsd(): string {
  return readStubFile('./xml/Message837.xsd');
}
export function getX12837PXslt(): string {
  return readStubFile('./xml/X12-837.xsl');
}
export function getX12850DfdlXsd(): string {
  return readStubFile('./xml/X12-850.dfdl.xsd');
}
export function getInvoice850Xsd(): string {
  return readStubFile('./xml/Invoice850.xsd');
}
export function getX12850ForEachXslt(): string {
  return readStubFile('./xml/X12-850-Invoice-for-each.xsl');
}
export function getCamelYamlDslJsonSchema(): string {
  return readStubFile('./json/camelYamlDsl.json');
}
export function getCartJsonSchema(): string {
  return readStubFile('./json/Cart.schema.json');
}
export function getAccountJsonSchema(): string {
  return readStubFile('./json/Account.schema.json');
}
export function getAccountNameRequiredJsonSchema(): string {
  return readStubFile('./json/AccountNameRequired.schema.json');
}
export function getShipOrderJsonSchema(): string {
  return readStubFile('./json/ShipOrder.schema.json');
}
export function getShipOrderJsonXslt(): string {
  return readStubFile('./json/ShipOrderJson.xsl');
}
export function getCartToShipOrderJsonXslt(): string {
  return readStubFile('./json/CartToShipOrderJson.xsl');
}
export function getConditionalMappingsToShipOrderJsonXslt(): string {
  return readStubFile('./json/ConditionalMappingsToShipOrderJson.xsl');
}
export function getMultipleForEachJsonXslt(): string {
  return readStubFile('./json/MultipleForEach.xsl');
}
export function getJsonBodyToShipOrderXslt(): string {
  return readStubFile('./json/JsonBodyToShipOrder.xsl');
}
export function getCommonTypesJsonSchema(): string {
  return readStubFile('./json/CommonTypes.schema.json');
}
export function getCustomerJsonSchema(): string {
  return readStubFile('./json/Customer.schema.json');
}
export function getOrderJsonSchema(): string {
  return readStubFile('./json/Order.schema.json');
}
/** Two files that refer to each other, a circular reference across files */
export function getCircularAJsonSchema(): string {
  return readStubFile('./json/CircularA.schema.json');
}
export function getCircularBJsonSchema(): string {
  return readStubFile('./json/CircularB.schema.json');
}
export function getFieldsBeyondFrontierJsonSchema(): string {
  return readStubFile('./json/FieldsBeyondFrontier.schema.json');
}
export function getMainWithRefJsonSchema(): string {
  return readStubFile('./json/MainWithRef.schema.json');
}
export function getProductJsonSchema(): string {
  return readStubFile('./json/nested/Product.schema.json');
}
export function getOrgXsd(): string {
  return readStubFile('./xml/Org.xsd');
}
export function getContactsXsd(): string {
  return readStubFile('./xml/Contacts.xsd');
}
export function getOrgToContactsXslt(): string {
  return readStubFile('./xml/OrgToContacts.xsl');
}
export function getExtensionSimpleXsd(): string {
  return readStubFile('./xml/ExtensionSimple.xsd');
}
export function getExtensionComplexXsd(): string {
  return readStubFile('./xml/ExtensionComplex.xsd');
}
export function getSchemaTestXsd(): string {
  return readStubFile('./xml/SchemaTest.xsd');
}
export function getRestrictionComplexXsd(): string {
  return readStubFile('./xml/RestrictionComplex.xsd');
}
export function getAttributeRefXsd(): string {
  return readStubFile('./xml/AttributeRef.xsd');
}
export function getAttributeRefNoNsXsd(): string {
  return readStubFile('./xml/AttributeRefNoNs.xsd');
}
export function getProhibitedComponentsXsd(): string {
  return readStubFile('./xml/ProhibitedComponents.xsd');
}
export function getProhibitedComponentsXslt(): string {
  return readStubFile('./xml/ProhibitedComponents.xsl');
}
export function getRestrictionSimpleXsd(): string {
  return readStubFile('./xml/RestrictionSimple.xsd');
}
export function getRestrictionInheritanceXsd(): string {
  return readStubFile('./xml/RestrictionInheritance.xsd');
}
export function getMultiLevelExtensionXsd(): string {
  return readStubFile('./xml/MultiLevelExtension.xsd');
}
export function getMultiLevelRestrictionXsd(): string {
  return readStubFile('./xml/MultiLevelRestriction.xsd');
}
export function getInvalidComplexExtensionXsd(): string {
  return readStubFile('./xml/InvalidComplexExtension.xsd');
}
export function getSimpleTypeInheritanceXsd(): string {
  return readStubFile('./xml/SimpleTypeInheritance.xsd');
}
export function getSimpleTypeRestrictionXsd(): string {
  return readStubFile('./xml/SimpleTypeRestriction.xsd');
}
export function getLazyLoadingTestXsd(): string {
  return readStubFile('./xml/LazyLoadingTest.xsd');
}
export function getLazyLoadingTestExtensionsXsd(): string {
  return readStubFile('./xml/LazyLoadingTestExtensions.xsd');
}
export function getAdtInXsd(): string {
  return readStubFile('./xml/ADT_IN.xsd');
}
export function getAdtOutXsd(): string {
  return readStubFile('./xml/ADT_OUT.xsd');
}
export function getElementRefXsd(): string {
  return readStubFile('./xml/element-ref.xsd');
}
export function getElementRefSingleRowXsd(): string {
  return readStubFile('./xml/element-ref-single-row.xsd');
}
export function getAccountLcXsd(): string {
  return readStubFile('./xml/account-lc.xsd');
}
export function getAccountNsXsd(): string {
  return readStubFile('./xml/account-ns.xsd');
}
export function getAccountNs2Xsd(): string {
  return readStubFile('./xml/account-ns2.xsd');
}
export function getMainWithIncludeXsd(): string {
  return readStubFile('./xml/MainWithInclude.xsd');
}
export function getCommonTypesXsd(): string {
  return readStubFile('./xml/CommonTypes.xsd');
}
export function getIncludeOnlyEntryXsd(): string {
  return readStubFile('./xml/IncludeOnlyEntry.xsd');
}
export function getRootDeclaredXsd(): string {
  return readStubFile('./xml/RootDeclared.xsd');
}
export function getMainWithImportXsd(): string {
  return readStubFile('./xml/MainWithImport.xsd');
}
export function getImportedTypesXsd(): string {
  return readStubFile('./xml/ImportedTypes.xsd');
}
export function getMultiIncludeMainXsd(): string {
  return readStubFile('./xml/MultiIncludeMain.xsd');
}
export function getMultiIncludeComponentAXsd(): string {
  return readStubFile('./xml/MultiIncludeComponentA.xsd');
}
export function getMultiIncludeComponentBXsd(): string {
  return readStubFile('./xml/MultiIncludeComponentB.xsd');
}
export function getCircularIncludeAXsd(): string {
  return readStubFile('./xml/CircularIncludeA.xsd');
}
export function getCircularIncludeBXsd(): string {
  return readStubFile('./xml/CircularIncludeB.xsd');
}
export function getInlineAttrSimpleTypeXsd(): string {
  return readStubFile('./xml/InlineAttrSimpleType.xsd');
}
export function getAnonymousGlobalElementRefLargeXsd(): string {
  return readStubFile('./xml/AnonymousGlobalElementRefLarge.xsd');
}
export function getUnknownApplyTemplateXslt(): string {
  return readStubFile('./xml/UnknownApplyTemplate.xsl');
}
export function getUnknownApplyTemplateAfterFieldXslt(): string {
  return readStubFile('./xml/UnknownApplyTemplateAfterField.xsl');
}
export function getUnknownApplyTemplateAfterAttributeCopyOfXslt(): string {
  return readStubFile('./xml/UnknownApplyTemplateAfterAttributeCopyOf.xsl');
}
export function getUnknownApplyTemplateBeforeFieldXslt(): string {
  return readStubFile('./xml/UnknownApplyTemplateBeforeField.xsl');
}
export function getDerivationMethodsXsd(): string {
  return readStubFile('./xml/DerivationMethods.xsd');
}
export function getConstraintsXsd(): string {
  return readStubFile('./xml/Constraints.xsd');
}
export function getWideDeepXsd(): string {
  return readStubFile('./xml/WideDeep.xsd');
}
export function getHl7OrmOrderChoiceXsd(): string {
  return readStubFile('./xml/Hl7OrmOrderChoice.xsd');
}
export function getHl7OrmOrderChoicePidMappingXslt(): string {
  return readStubFile('./xml/Hl7OrmOrderChoicePidMapping.xsl');
}
export function getNamedTypesBeyondFrontierXsd(): string {
  return readStubFile('./xml/NamedTypesBeyondFrontier.xsd');
}
export function getFieldSubstitutionXsd(): string {
  return readStubFile('./xml/FieldSubstitution.xsd');
}
export function getFieldSubstitutionNoNsXsd(): string {
  return readStubFile('./xml/FieldSubstitutionNoNs.xsd');
}
export function getChoiceWithAbstractXsd(): string {
  return readStubFile('./xml/ChoiceWithAbstract.xsd');
}
export function getChoiceWithNamedTypesXsd(): string {
  return readStubFile('./xml/ChoiceWithNamedTypes.xsd');
}
export function getNonAbstractSubstitutionXsd(): string {
  return readStubFile('./xml/NonAbstractSubstitution.xsd');
}
export function getAnnotatedFieldsXsd(): string {
  return readStubFile('./xml/AnnotatedFields.xsd');
}
export function getRawTextNodeXslt(): string {
  return readStubFile('./xml/RawTextNode.xsl');
}
export function getXslTextNodeXslt(): string {
  return readStubFile('./xml/XslTextNode.xsl');
}
export function getWhitespaceTextNodeXslt(): string {
  return readStubFile('./xml/WhitespaceTextNode.xsl');
}
export function getShipOrderWithCommentXslt(): string {
  return readStubFile('./xml/ShipOrderWithComment.xsl');
}
export function getShipOrderWithMultipleCommentsXslt(): string {
  return readStubFile('./xml/ShipOrderWithMultipleComments.xsl');
}
export function getShipOrderManuallyEditedXslt(): string {
  return readStubFile('./xml/ShipOrderManuallyEdited.xsl');
}
export function getVariableSimpleXslt(): string {
  return readStubFile('./xml/VariableSimple.xsl');
}
export function getVariableReservedNamesXslt(): string {
  return readStubFile('./xml/VariableReservedNames.xsl');
}
export function getVariableBeforeFieldXslt(): string {
  return readStubFile('./xml/VariableBeforeField.xsl');
}
export function getVariableEmptyNameXslt(): string {
  return readStubFile('./xml/VariableEmptyName.xsl');
}
export function getVariableNestedInForEachXslt(): string {
  return readStubFile('./xml/VariableNestedInForEach.xsl');
}
export function getVariableStylesheetXslt(): string {
  return readStubFile('./xml/VariableStylesheet.xsl');
}
export function getVariableStylesheetReservedNamesXslt(): string {
  return readStubFile('./xml/VariableStylesheetReservedNames.xsl');
}
export function getVariableStylesheetTextContentXslt(): string {
  return readStubFile('./xml/VariableStylesheetTextContent.xsl');
}
/** A stylesheet variable kept as written (`as` and a comment) that refers to another stylesheet variable */
export function getVariableStylesheetPreservedXslt(): string {
  return readStubFile('./xml/VariableStylesheetPreserved.xsl');
}
export function getVariableTemplateXslt(): string {
  return readStubFile('./xml/VariableTemplate.xsl');
}
export function getOrderInfoXsd(): string {
  return readStubFile('./xml/OrderInfo.xsd');
}
export function getEnvelopeXsd(): string {
  return readStubFile('./xml/Envelope.xsd');
}
export function getShipOrderEmptyMappingXslt(): string {
  return readStubFile('./xml/ShipOrderEmptyMapping.xsl');
}
export function getFieldSubstitutionToFieldSubstitutionXslt(): string {
  return readStubFile('./xml/FieldSubstitutionToFieldSubstitution.xsl');
}
export function getSchemaTestToSchemaTestXslt(): string {
  return readStubFile('./xml/SchemaTestToSchemaTest.xsl');
}

export const TYPE_BINDING_COLLISION_NS = { t: 'urn:t' };

const TYPE_BINDING_COLLISION_ORDERS: Record<'before' | 'after', string[]> = {
  before: ['OtherLeaf', '<unrelated>', 'Types', 'Members', 'Entry', 'MemberTypes', 'MemberFile'],
  after: ['Types', 'Members', 'OtherLeaf', '<unrelated>', 'Entry', 'MemberTypes', 'MemberFile'],
};

export class TestUtil {
  static createSourceOrderDoc() {
    return TestUtil.createSourceBodyDoc('shipOrder.xsd', getShipOrderXsd());
  }

  /**
   * A source `ShipOrder` whose `Item` occurs once, so a path such as `/ns0:ShipOrder/Item/Note` selects
   * at most one node and is an optional source outside any `for-each`, unlike in
   * {@link createSourceOrderDoc}, where `Item` repeats.
   */
  static createSingleItemSourceOrderDoc() {
    return TestUtil.createSourceBodyDoc('shipOrderSingleItem.xsd', getShipOrderSingleItemXsd());
  }

  private static createSourceBodyDoc(fileName: string, content: string) {
    const definition = new DocumentDefinition(
      DocumentType.SOURCE_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        [fileName]: content,
      },
    );
    const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  static createCamelSpringXsdSourceDoc() {
    const definition = new DocumentDefinition(
      DocumentType.SOURCE_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'camelSpring.xsd': getCamelSpringXsd(),
      },
    );
    const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  static createTargetOrderDoc() {
    const definition = new DocumentDefinition(
      DocumentType.TARGET_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'shipOrder.xsd': getShipOrderXsd(),
      },
    );
    const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  /**
   * Target document for `ChoiceWithAbstract.xsd`, rooted at `Notification` (the schema also declares
   * `AbstractMessage`, `Email` and `SMS` as top-level elements, so the root must be picked explicitly).
   * Used by choice-wrapper schema order tests.
   */
  static createChoiceWithAbstractTargetDoc() {
    const rootElementChoice: RootElementOption = {
      namespaceUri: 'http://www.example.com/CHOICE_ABSTRACT',
      name: 'Notification',
    };
    const definition = new DocumentDefinition(
      DocumentType.TARGET_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'ChoiceWithAbstract.xsd': getChoiceWithAbstractXsd(),
      },
      rootElementChoice,
    );
    const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  static createJSONSourceBodyOrderDoc() {
    const definition = new DocumentDefinition(
      DocumentType.SOURCE_BODY,
      DocumentDefinitionType.JSON_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'shipOrder.json': getShipOrderJsonSchema(),
      },
    );
    const result = JsonSchemaDocumentService.createJsonSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  static createJSONTargetOrderDoc() {
    const definition = new DocumentDefinition(
      DocumentType.TARGET_BODY,
      DocumentDefinitionType.JSON_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'shipOrder.json': getShipOrderJsonSchema(),
      },
    );
    const result = JsonSchemaDocumentService.createJsonSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  static createExtensionSimpleDoc() {
    const definition = new DocumentDefinition(
      DocumentType.TARGET_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'extensionSimple.xsd': getExtensionSimpleXsd(),
      },
    );
    const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  static createNamedTypesBeyondFrontierDoc(fieldTypeOverrides?: IFieldTypeOverride[]) {
    const definition = new DocumentDefinition(
      DocumentType.TARGET_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'namedTypesBeyondFrontier.xsd': getNamedTypesBeyondFrontierXsd(),
      },
      undefined,
      fieldTypeOverrides,
    );
    const result = XmlSchemaDocumentService.createXmlSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  /**
   * A source document from an `xs:redefine` stub directory, attached in the given order, with an explicit entry
   * schema file. Throws only when the set does not load, so a set with a cycle warning still returns its document.
   *
   * @param dir - The stub directory, e.g. `redefine/shadowing`
   * @param order - The file names in attach order
   * @param entrySchemaFile - The entry schema file
   */
  static createRedefineDoc(dir: string, order: string[], entrySchemaFile = 'implementation.xsd') {
    const files = Object.fromEntries(order.map((name) => [name, getXmlStubFile(`${dir}/${name}`)]));
    const result = XmlSchemaDocumentService.createXmlSchemaDocument(
      new DocumentDefinition(
        DocumentType.SOURCE_BODY,
        DocumentDefinitionType.XML_SCHEMA,
        BODY_DOCUMENT_ID,
        files,
        undefined,
        undefined,
        undefined,
        undefined,
        entrySchemaFile,
      ),
    );
    if (!result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  /**
   * The `type-binding-collision` stub set with entry `Entry.xsd` and root `{urn:t}R`, plus one unrelated file that
   * declares the same QNames. `order` is the attach order: `before` makes the unrelated file parse before
   * `Entry.xsd`, `after` makes it parse after.
   */
  static createTypeBindingCollisionDefinition(
    unrelated: 'OtherSimpleKind' | 'OtherDifferentKind',
    order: 'before' | 'after',
    fieldSubstitutions?: IFieldSubstitution[],
  ) {
    const files: Record<string, string> = {};
    for (const stem of TYPE_BINDING_COLLISION_ORDERS[order]) {
      const name = `${stem === '<unrelated>' ? unrelated : stem}.xsd`;
      files[name] = getXmlStubFile(`type-binding-collision/${name}`);
    }
    return new DocumentDefinition(
      DocumentType.SOURCE_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      files,
      { namespaceUri: TYPE_BINDING_COLLISION_NS.t, name: 'R' },
      undefined,
      undefined,
      fieldSubstitutions,
      'Entry.xsd',
    );
  }

  static createFieldsBeyondFrontierJsonDoc() {
    const definition = new DocumentDefinition(
      DocumentType.TARGET_BODY,
      DocumentDefinitionType.JSON_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'fieldsBeyondFrontier.schema.json': getFieldsBeyondFrontierJsonSchema(),
      },
    );
    const result = JsonSchemaDocumentService.createJsonSchemaDocument(definition);
    if (result.validationStatus !== 'success' || !result.document) {
      throw new Error(result.errors?.map((e) => e.message).join('; ') || 'Failed to create document');
    }
    return result.document;
  }

  static createParamOrderDoc(name: string, schemaType?: DocumentDefinitionType, content?: string) {
    let answer: BaseDocument;
    if (schemaType === DocumentDefinitionType.JSON_SCHEMA) {
      const definition = new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, name, {
        [`${name}.json`]: content || getCartJsonSchema(),
      });
      answer = JsonSchemaDocumentService.createJsonSchemaDocument(definition).document!;
    } else {
      const definition = new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.XML_SCHEMA, name, {
        [`${name}.xsd`]: content || getShipOrderXsd(),
      });
      answer = XmlSchemaDocumentService.createXmlSchemaDocument(definition).document!;
    }
    answer.name = name;
    return answer;
  }

  static createParameterMap() {
    const sourceParamDoc = TestUtil.createParamOrderDoc('sourceParam1');
    const sourcePrimitiveParamDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.Primitive, 'primitive'),
    );
    const cartParamDoc = TestUtil.createParamOrderDoc('cart', DocumentDefinitionType.XML_SCHEMA, getCartXsd());
    return new Map<string, IDocument>([
      ['sourceParam1', sourceParamDoc],
      ['primitive', sourcePrimitiveParamDoc],
      ['cart', cartParamDoc],
    ]);
  }

  static createJSONParameterMap() {
    const sourcePrimitiveParamDoc = new PrimitiveDocument(
      new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.Primitive, 'primitive'),
    );
    const cartParamDoc = TestUtil.createParamOrderDoc('cart', DocumentDefinitionType.JSON_SCHEMA, getCartJsonSchema());
    const cart2ParamDoc = TestUtil.createParamOrderDoc(
      'cart2',
      DocumentDefinitionType.JSON_SCHEMA,
      getCartJsonSchema(),
    );
    return new Map<string, IDocument>([
      ['primitive', sourcePrimitiveParamDoc],
      ['cart', cartParamDoc],
      ['cart2', cart2ParamDoc],
    ]);
  }

  static createAdtInDoc() {
    const definition = new DocumentDefinition(
      DocumentType.SOURCE_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'ADT_IN.xsd': getAdtInXsd(),
      },
    );
    return XmlSchemaDocumentService.createXmlSchemaDocument(definition);
  }

  static createAdtOutDoc() {
    const definition = new DocumentDefinition(
      DocumentType.TARGET_BODY,
      DocumentDefinitionType.XML_SCHEMA,
      BODY_DOCUMENT_ID,
      {
        'ADT_OUT.xsd': getAdtOutXsd(),
      },
    );
    return XmlSchemaDocumentService.createXmlSchemaDocument(definition);
  }

  static seedDocument(
    updateDocument: (document: IDocument, definition: DocumentDefinition, previousDocumentReferenceId: string) => void,
    document: IDocument,
    previousDocumentReferenceId = '',
  ) {
    updateDocument(document, document.definition, previousDocumentReferenceId);
  }
}
