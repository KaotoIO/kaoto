import { JSONSchema7 } from 'json-schema';

import { DocumentDefinition, DocumentDefinitionType, DocumentType } from '../../../models/datamapper';
import { NS_XPATH_FUNCTIONS } from '../../../models/datamapper/standard-namespaces';
import { FieldOverrideVariant, Types } from '../../../models/datamapper/types';
import { QName } from '../../../xml-schema-ts/QName';
import {
  JsonSchemaCollection,
  JsonSchemaDocument,
  JsonSchemaField,
  JsonSchemaMetadata,
} from './json-schema-document.model';
import { JsonSchemaDocumentUtilService } from './json-schema-document-util.service';
import { JsonSchemaTypesService } from './json-schema-types.service';

describe('JsonSchemaDocumentUtilService', () => {
  describe('getChildField()', () => {
    it('should find child field by key', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);
      const child1 = new JsonSchemaField(doc, 'child1', Types.String);
      const child2 = new JsonSchemaField(doc, 'child2', Types.Integer);
      parent.fields.push(child1, child2);

      const result = JsonSchemaDocumentUtilService.getChildField(parent, Types.String, 'child1', NS_XPATH_FUNCTIONS);

      expect(result).toBeDefined();
      expect((result as JsonSchemaField).key).toBe('child1');
    });

    it('should return undefined when key does not match', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);
      const child1 = new JsonSchemaField(doc, 'child1', Types.String);
      parent.fields.push(child1);

      const result = JsonSchemaDocumentUtilService.getChildField(
        parent,
        Types.String,
        'nonexistent',
        NS_XPATH_FUNCTIONS,
      );

      expect(result).toBeUndefined();
    });

    it('should return undefined when type does not match', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);
      const child1 = new JsonSchemaField(doc, 'child1', Types.String);
      parent.fields.push(child1);

      const result = JsonSchemaDocumentUtilService.getChildField(parent, Types.Integer, 'child1', NS_XPATH_FUNCTIONS);

      expect(result).toBeUndefined();
    });

    it('should return undefined when no namespace is given, as JSON fields belong to the fn namespace', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);
      const child1 = new JsonSchemaField(doc, 'child1', Types.String);
      parent.fields.push(child1);

      const result = JsonSchemaDocumentUtilService.getChildField(parent, Types.String, 'child1', '');

      expect(result).toBeUndefined();
    });

    it('should find field inside choice member', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);
      const regularField = new JsonSchemaField(doc, 'regularField', Types.String);

      const choiceField = new JsonSchemaField(doc, 'contactChoice', Types.Container);
      choiceField.wrapperKind = 'choice';
      const emailField = new JsonSchemaField(doc, 'email', Types.String);
      const phoneField = new JsonSchemaField(doc, 'phone', Types.String);
      choiceField.fields.push(emailField, phoneField);

      parent.fields.push(regularField, choiceField);

      const result = JsonSchemaDocumentUtilService.getChildField(parent, Types.String, 'email', NS_XPATH_FUNCTIONS);

      expect(result).toBeDefined();
      expect((result as JsonSchemaField).key).toBe('email');
    });

    it('should prefer direct child over choice member with same key', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);
      const directEmail = new JsonSchemaField(doc, 'email', Types.String);

      const choiceField = new JsonSchemaField(doc, 'contactChoice', Types.Container);
      choiceField.wrapperKind = 'choice';
      const choiceEmail = new JsonSchemaField(doc, 'email', Types.Integer);
      choiceField.fields.push(choiceEmail);

      parent.fields.push(directEmail, choiceField);

      const result = JsonSchemaDocumentUtilService.getChildField(parent, Types.String, 'email', NS_XPATH_FUNCTIONS);

      expect(result).toBeDefined();
      expect((result as JsonSchemaField).type).toBe(Types.String);
    });

    it('should find field in nested choice', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);

      const outerChoice = new JsonSchemaField(doc, 'outerChoice', Types.Container);
      outerChoice.wrapperKind = 'choice';

      const innerChoice = new JsonSchemaField(doc, 'innerChoice', Types.Container);
      innerChoice.wrapperKind = 'choice';

      const deepField = new JsonSchemaField(doc, 'deepField', Types.String);
      innerChoice.fields.push(deepField);
      outerChoice.fields.push(innerChoice);
      parent.fields.push(outerChoice);

      const result = JsonSchemaDocumentUtilService.getChildField(parent, Types.String, 'deepField', NS_XPATH_FUNCTIONS);

      expect(result).toBeDefined();
      expect((result as JsonSchemaField).key).toBe('deepField');
    });

    it('should return undefined when field not found in choice or regular fields', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);
      const regularField = new JsonSchemaField(doc, 'regularField', Types.String);

      const choiceField = new JsonSchemaField(doc, 'contactChoice', Types.Container);
      choiceField.wrapperKind = 'choice';
      const emailField = new JsonSchemaField(doc, 'email', Types.String);
      choiceField.fields.push(emailField);

      parent.fields.push(regularField, choiceField);

      const result = JsonSchemaDocumentUtilService.getChildField(
        parent,
        Types.String,
        'nonexistent',
        NS_XPATH_FUNCTIONS,
      );

      expect(result).toBeUndefined();
    });

    it('should handle empty choice', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);
      const regularField = new JsonSchemaField(doc, 'regularField', Types.String);

      const emptyChoice = new JsonSchemaField(doc, 'emptyChoice', Types.Container);
      emptyChoice.wrapperKind = 'choice';

      parent.fields.push(regularField, emptyChoice);

      const result = JsonSchemaDocumentUtilService.getChildField(parent, Types.String, 'email', NS_XPATH_FUNCTIONS);

      expect(result).toBeUndefined();
    });

    it('should handle multiple choices in same parent', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const parent = new JsonSchemaField(doc, 'parent', Types.Container);

      const contactChoice = new JsonSchemaField(doc, 'contactChoice', Types.Container);
      contactChoice.wrapperKind = 'choice';
      const emailField = new JsonSchemaField(doc, 'email', Types.String);
      const phoneField = new JsonSchemaField(doc, 'phone', Types.String);
      contactChoice.fields.push(emailField, phoneField);

      const addressChoice = new JsonSchemaField(doc, 'addressChoice', Types.Container);
      addressChoice.wrapperKind = 'choice';
      const streetField = new JsonSchemaField(doc, 'street', Types.String);
      const cityField = new JsonSchemaField(doc, 'city', Types.String);
      addressChoice.fields.push(streetField, cityField);

      parent.fields.push(contactChoice, addressChoice);

      const emailResult = JsonSchemaDocumentUtilService.getChildField(
        parent,
        Types.String,
        'email',
        NS_XPATH_FUNCTIONS,
      );
      expect(emailResult).toBeDefined();
      expect((emailResult as JsonSchemaField).key).toBe('email');

      const streetResult = JsonSchemaDocumentUtilService.getChildField(
        parent,
        Types.String,
        'street',
        NS_XPATH_FUNCTIONS,
      );
      expect(streetResult).toBeDefined();
      expect((streetResult as JsonSchemaField).key).toBe('street');
    });
  });

  describe('toJsonPointerToken()', () => {
    it.each([
      ['Address', 'Address'],
      ['a/b', 'a~1b'],
      ['a~b', 'a~0b'],
      ['~/', '~0~1'],
      ['~1', '~01'],
    ])('should escape %j as %j', (name, token) => {
      expect(JsonSchemaDocumentUtilService.toJsonPointerToken(name)).toBe(token);
    });
  });

  describe('toXsltTypeName()', () => {
    it('should return "string" for String type', () => {
      expect(JsonSchemaDocumentUtilService.toXsltTypeName(Types.String)).toBe('string');
    });

    it('should return "number" for Integer type', () => {
      expect(JsonSchemaDocumentUtilService.toXsltTypeName(Types.Integer)).toBe('number');
    });

    it('should return "number" for Numeric type', () => {
      expect(JsonSchemaDocumentUtilService.toXsltTypeName(Types.Numeric)).toBe('number');
    });

    it('should return "boolean" for Boolean type', () => {
      expect(JsonSchemaDocumentUtilService.toXsltTypeName(Types.Boolean)).toBe('boolean');
    });

    it('should return "array" for Array type', () => {
      expect(JsonSchemaDocumentUtilService.toXsltTypeName(Types.Array)).toBe('array');
    });

    it('should return "map" for Container type', () => {
      expect(JsonSchemaDocumentUtilService.toXsltTypeName(Types.Container)).toBe('map');
    });

    it('should return "map" for AnyType (default)', () => {
      expect(JsonSchemaDocumentUtilService.toXsltTypeName(Types.AnyType)).toBe('map');
    });
  });

  describe('electFieldTypeFromSchema()', () => {
    it.each<[string, JSONSchema7, Types]>([
      ['items without a type', { items: { type: 'string' } }, Types.Array],
      ['properties without a type', { properties: { name: { type: 'string' } } }, Types.Container],
      ['neither type, items nor properties', {}, Types.AnyType],
      ['array before object', { type: ['object', 'array'] }, Types.Array],
      ['object before string', { type: ['string', 'object'] }, Types.Container],
      ['string before integer', { type: ['integer', 'string'] }, Types.String],
      ['integer before number', { type: ['number', 'integer'] }, Types.Integer],
      ['number before boolean', { type: ['boolean', 'number'] }, Types.Numeric],
      ['boolean alongside null', { type: ['null', 'boolean'] }, Types.Boolean],
      ['null only', { type: 'null' }, Types.AnyType],
    ])('should elect the field type for %s', (_description, schema, expected) => {
      const metadata: JsonSchemaMetadata = { ...schema, identifier: 'test-schema', filePath: 'test.json', path: '#' };

      const result = JsonSchemaDocumentUtilService.electFieldTypeFromSchema(metadata);

      expect(result).toBe(expected);
    });
  });

  describe('parseTypeOverride()', () => {
    it('should parse primitive type override', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const field = new JsonSchemaField(doc, 'testField', Types.AnyType);

      const result = JsonSchemaTypesService.parseTypeOverride('string', {}, field);

      expect(result.type).toBe(Types.String);
      expect(result.typeQName).toEqual(new QName(null, 'string'));
      expect(result.variant).toBe(FieldOverrideVariant.SAFE);
    });

    it('should parse number type override', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const field = new JsonSchemaField(doc, 'testField', Types.AnyType);

      const result = JsonSchemaTypesService.parseTypeOverride('number', {}, field);

      expect(result.type).toBe(Types.Numeric);
      expect(result.typeQName).toEqual(new QName(null, 'number'));
      expect(result.variant).toBe(FieldOverrideVariant.SAFE);
    });

    it('should parse boolean type override', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const field = new JsonSchemaField(doc, 'testField', Types.AnyType);

      const result = JsonSchemaTypesService.parseTypeOverride('boolean', {}, field);

      expect(result.type).toBe(Types.Boolean);
      expect(result.typeQName).toEqual(new QName(null, 'boolean'));
      expect(result.variant).toBe(FieldOverrideVariant.SAFE);
    });

    it('should parse array type override', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const field = new JsonSchemaField(doc, 'testField', Types.AnyType);

      const result = JsonSchemaTypesService.parseTypeOverride('array', {}, field);

      expect(result.type).toBe(Types.Array);
      expect(result.typeQName).toEqual(new QName(null, 'array'));
      expect(result.variant).toBe(FieldOverrideVariant.SAFE);
    });

    it('should parse object type override', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const field = new JsonSchemaField(doc, 'testField', Types.AnyType);

      const result = JsonSchemaTypesService.parseTypeOverride('object', {}, field);

      expect(result.type).toBe(Types.Container);
      expect(result.typeQName).toEqual(new QName(null, 'object'));
      expect(result.variant).toBe(FieldOverrideVariant.SAFE);
    });

    it('should parse type reference with #/ prefix as Container', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const field = new JsonSchemaField(doc, 'testField', Types.AnyType);

      const result = JsonSchemaTypesService.parseTypeOverride('#/definitions/MyType', {}, field);

      expect(result.type).toBe(Types.Container);
      expect(result.typeQName).toEqual(new QName(null, '#/definitions/MyType'));
      expect(result.variant).toBe(FieldOverrideVariant.SAFE);
    });

    it('should return FORCE variant when overriding non-AnyType field', () => {
      const doc = new JsonSchemaDocument(
        new DocumentDefinition(DocumentType.PARAM, DocumentDefinitionType.JSON_SCHEMA, 'test-doc'),
      );
      const field = new JsonSchemaField(doc, 'testField', Types.String);

      const result = JsonSchemaTypesService.parseTypeOverride('number', {}, field);

      expect(result.type).toBe(Types.Numeric);
      expect(result.variant).toBe(FieldOverrideVariant.FORCE);
    });
  });

  describe('mapTypeStringToEnum()', () => {
    it('should map "string" to String type', () => {
      expect(JsonSchemaTypesService.mapTypeStringToEnum('string')).toBe(Types.String);
    });

    it('should map "number" to Numeric type', () => {
      expect(JsonSchemaTypesService.mapTypeStringToEnum('number')).toBe(Types.Numeric);
    });

    it('should map "integer" to Integer type', () => {
      expect(JsonSchemaTypesService.mapTypeStringToEnum('integer')).toBe(Types.Integer);
    });

    it('should map "boolean" to Boolean type', () => {
      expect(JsonSchemaTypesService.mapTypeStringToEnum('boolean')).toBe(Types.Boolean);
    });

    it('should map "array" to Array type', () => {
      expect(JsonSchemaTypesService.mapTypeStringToEnum('array')).toBe(Types.Array);
    });

    it('should map "object" to Container type', () => {
      expect(JsonSchemaTypesService.mapTypeStringToEnum('object')).toBe(Types.Container);
    });

    it('should fallback to AnyType for unknown type string', () => {
      expect(JsonSchemaTypesService.mapTypeStringToEnum('unknown')).toBe(Types.AnyType);
    });
  });

  describe('createJsonSchemaReference()', () => {
    it('should create reference for internal $ref', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
        definitions: {
          Address: {
            type: 'object',
            properties: {
              street: { type: 'string' },
            },
          },
        },
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      const result = JsonSchemaDocumentUtilService.createJsonSchemaReference(
        '#/definitions/Address',
        schema,
        collection,
      );

      expect(result).not.toBeNull();
      expect(result!.getLocalPart()).toBe('/definitions/Address');
      expect(result!.isExternal()).toBe(false);
      expect(result!.getSchema().identifier).toBe('test-schema');
    });

    it('should create reference for external $ref by identifier', () => {
      const schema1: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema1-id',
        filePath: 'schema1.json',
        path: '#',
      };

      const schema2: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema2-id',
        filePath: 'schema2.json',
        path: '#',
        definitions: {
          Contact: {
            type: 'object',
            properties: {
              email: { type: 'string' },
            },
          },
        },
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema1);
      collection.addJsonSchema(schema2);

      const result = JsonSchemaDocumentUtilService.createJsonSchemaReference(
        'schema2-id#/definitions/Contact',
        schema1,
        collection,
      );

      expect(result).not.toBeNull();
      expect(result!.isExternal()).toBe(true);
      expect(result!.getSchema().identifier).toBe('schema2-id');
      expect(result!.getLocalPart()).toBe('/definitions/Contact');
    });

    it('should create reference for external $ref by filename', () => {
      const schema1: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema1-id',
        filePath: 'schema1.json',
        path: '#',
      };

      const schema2: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema2-id',
        filePath: 'schema2.json',
        path: '#',
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema1);
      collection.addJsonSchema(schema2);

      const result = JsonSchemaDocumentUtilService.createJsonSchemaReference(
        './schema2.json#/definitions/Type',
        schema1,
        collection,
      );

      expect(result).not.toBeNull();
      expect(result!.isExternal()).toBe(true);
      expect(result!.getSchema().identifier).toBe('schema2-id');
    });

    it('should throw error for non-existent external schema', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      expect(() => {
        JsonSchemaDocumentUtilService.createJsonSchemaReference('./missing.json#/definitions/Type', schema, collection);
      }).toThrow(/Cannot resolve external schema reference/);
    });

    it('should return null for empty ref', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      const result = JsonSchemaDocumentUtilService.createJsonSchemaReference('', schema, collection);

      expect(result).toBeNull();
    });

    it('should throw for a reference to a folder instead of matching any loaded schema', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
      };
      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      expect(() => {
        JsonSchemaDocumentUtilService.createJsonSchemaReference('types/#/definitions/Type', schema, collection);
      }).toThrow(/Cannot resolve external schema reference/);
    });

    it('should handle ref without fragment', () => {
      const schema1: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema1-id',
        filePath: 'schema1.json',
        path: '#',
      };

      const schema2: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema2-id',
        filePath: 'schema2.json',
        path: '#',
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema1);
      collection.addJsonSchema(schema2);

      const result = JsonSchemaDocumentUtilService.createJsonSchemaReference('schema2-id', schema1, collection);

      expect(result).not.toBeNull();
      expect(result!.getLocalPart()).toBe('');
      expect(result!.getSchema().identifier).toBe('schema2-id');
    });
  });

  describe('resolveJsonSchemaReference()', () => {
    it('should resolve reference to definition', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
        definitions: {
          Address: {
            type: 'object',
            properties: {
              street: { type: 'string' },
              city: { type: 'string' },
            },
          },
        },
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference('#/definitions/Address', schema, collection);
      const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

      expect(definition).toBeDefined();
      expect(definition).toEqual(schema.definitions!.Address);
    });

    it('should resolve reference to nested property', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
        definitions: {
          Address: {
            type: 'object',
            properties: {
              street: { type: 'string' },
            },
          },
        },
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference(
        '#/definitions/Address/properties/street',
        schema,
        collection,
      );
      const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

      expect(definition).toBeDefined();
      expect(definition).toEqual({ type: 'string' });
    });

    it('should return schema for root reference', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
        properties: {
          name: { type: 'string' },
        },
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference('#', schema, collection);
      const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

      expect(definition).toBeDefined();
      expect(definition).toEqual(schema);
    });

    it('should return schema for empty path reference', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
      };

      const schema2: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema2-id',
        filePath: 'schema2.json',
        path: '#',
        properties: {
          value: { type: 'number' },
        },
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);
      collection.addJsonSchema(schema2);

      const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference('schema2-id', schema, collection);
      const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

      expect(definition).toBeDefined();
      expect(definition).toEqual(schema2);
    });

    it('should return undefined for non-existent path', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
        definitions: {},
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference('#/definitions/Missing', schema, collection);
      const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

      expect(definition).toBeUndefined();
    });

    it('should handle path with special JSON pointer characters', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
        definitions: {
          'foo~bar': {
            type: 'string',
          },
          'baz/qux': {
            type: 'number',
          },
        },
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);

      const ref1 = JsonSchemaDocumentUtilService.createJsonSchemaReference(
        '#/definitions/foo~0bar',
        schema,
        collection,
      );
      const definition1 = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref1!);

      expect(definition1).toBeDefined();
      expect(definition1).toEqual({ type: 'string' });

      const ref2 = JsonSchemaDocumentUtilService.createJsonSchemaReference(
        '#/definitions/baz~1qux',
        schema,
        collection,
      );
      const definition2 = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref2!);

      expect(definition2).toBeDefined();
      expect(definition2).toEqual({ type: 'number' });
    });

    it('should resolve a fragment that has no leading slash', () => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
        definitions: { Address: { type: 'object' } },
      };
      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);
      const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference('#definitions/Address', schema, collection);

      const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

      expect(definition).toEqual({ type: 'object' });
    });

    it.each(['#/definitions//Address', '#/definitions/Address/'])('should skip empty segments in %s', (refString) => {
      const schema: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'test-schema',
        filePath: 'test.json',
        path: '#',
        definitions: { Address: { type: 'object' } },
      };
      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema);
      const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference(refString, schema, collection);

      const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

      expect(definition).toEqual({ type: 'object' });
    });

    it.each(['#/definitions/Missing/properties/street', '#/definitions/Address/type/length'])(
      'should return undefined when %s continues below a missing or primitive value',
      (refString) => {
        const schema: JsonSchemaMetadata = {
          type: 'object',
          identifier: 'test-schema',
          filePath: 'test.json',
          path: '#',
          definitions: { Address: { type: 'object' } },
        };
        const collection = new JsonSchemaCollection();
        collection.addJsonSchema(schema);
        const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference(refString, schema, collection);

        const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

        expect(definition).toBeUndefined();
      },
    );

    it('should resolve external reference', () => {
      const schema1: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema1-id',
        filePath: 'schema1.json',
        path: '#',
      };

      const schema2: JsonSchemaMetadata = {
        type: 'object',
        identifier: 'schema2-id',
        filePath: 'schema2.json',
        path: '#',
        definitions: {
          Contact: {
            type: 'object',
            properties: {
              email: { type: 'string' },
              phone: { type: 'string' },
            },
          },
        },
      };

      const collection = new JsonSchemaCollection();
      collection.addJsonSchema(schema1);
      collection.addJsonSchema(schema2);

      const ref = JsonSchemaDocumentUtilService.createJsonSchemaReference(
        'schema2-id#/definitions/Contact',
        schema1,
        collection,
      );
      const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref!);

      expect(definition).toBeDefined();
      expect(definition).toEqual(schema2.definitions!.Contact);
    });
  });
});
