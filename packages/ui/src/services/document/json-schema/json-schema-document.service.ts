import { JSONSchema7Definition } from 'json-schema';

import { DocumentDefinition } from '../../../models/datamapper';
import { Types } from '../../../models/datamapper/types';
import { QName } from '../../../xml-schema-ts/QName';
import { canTrustStoredPaths } from '../../schema-fingerprint';
import { DocumentUtilService } from '../document-util.service';
import type { JsonSchemaAnalysisReport } from './json-schema-analysis.service';
import { JsonSchemaAnalysisService } from './json-schema-analysis.service';
import {
  bindingRequiredOf,
  CreateJsonSchemaDocumentResult,
  JsonSchemaCollection,
  JsonSchemaDocument,
  JsonSchemaField,
  JsonSchemaMetadata,
  JsonSchemaParentType,
  JsonSchemaReference,
  JsonSchemaTypeFragment,
} from './json-schema-document.model';
import { JsonSchemaDocumentUtilService } from './json-schema-document-util.service';
import { JsonSchemaTypesService } from './json-schema-types.service';

/**
 * Whether `definition` is `true`, `false` or `{}`: a schema without keywords, so it gives no type and no fields.
 */
const hasNoKeywords = (definition: JSONSchema7Definition): definition is boolean | Record<string, never> =>
  typeof definition === 'boolean' || Object.keys(definition).length === 0;

/**
 * The fragment of a definition without keywords. `true` and `{}` allow any value and `false` allows none; none of them
 * names a type, so a field that refers to one keeps the type it declares itself, or gets any type without one. The
 * DataMapper can't show that a field referring to `false` can't be there, so that field stays.
 */
const createFragmentWithoutType = (): JsonSchemaTypeFragment => ({ fields: [], namedTypeFragmentRefs: [] });

/**
 * The collection of JSON schema handling logic. {@link createJsonSchemaDocument} consumes JSON schema
 * file and generate a {@link JsonSchemaDocument} object.
 *
 * Keywords next to a `$ref` add to the referenced definition, as JSON Schema reads them from 2019-09 on, rather than
 * being ignored as draft-07 says (§8.3). #4954 tracks the keywords that aren't applied yet.
 *
 * @see JsonSchemaDocumentUtilService
 */
export class JsonSchemaDocumentService {
  /**
   * The public entry point to create a {@link JsonSchemaDocument} out of the JSON schema file.
   * The process is separated to 2 steps to ensure schema definitions are parsed first before it's referenced through
   * `$ref`.
   * Firstly, {@link populateFieldFromSchema} populates the fields into {@link JsonSchemaDocument}. At this point, fields
   * and type fragments might be missing `type` in case the actual type is defined in `$ref` referent.
   * Secondary, {@link updateFieldTypes} gathers the `type` declaration by walking through the `$ref` and update
   * the `type` of fields and type fragments accordingly. This readahead step of the field type is necessary for
   * JSON support to avoid {@link JsonSchemaField} recreation when a fragment is adopted at
   * {@link JsonSchemaField.adoptTypeFragments}.
   * After these 2 steps processing, this method returns the generated {@link JsonSchemaDocument} object.
   *
   * @param definition The DocumentDefinition containing schema information
   * @returns CreateJsonSchemaDocumentResult with document and validation status
   */
  static createJsonSchemaDocument(
    definition: DocumentDefinition,
    namespaceMap: Record<string, string> = {},
  ): CreateJsonSchemaDocumentResult {
    const filePaths = Object.keys(definition.definitionFiles || {});
    if (filePaths.length === 0) {
      return {
        validationStatus: 'error',
        errors: [{ message: 'No schema files provided in DocumentDefinition' }],
        documentDefinition: definition,
      };
    }

    const schemas: JsonSchemaMetadata[] = [];

    for (const filePath of filePaths) {
      const fileContent = definition.definitionFiles![filePath];
      const metadata = JsonSchemaDocumentUtilService.parseJsonSchema(fileContent, filePath);
      schemas.push(metadata);
    }

    let primarySchema = schemas[0];
    if (definition.rootElementChoice?.name) {
      const found = schemas.find(
        (s) => s.filePath === definition.rootElementChoice!.name || s.identifier === definition.rootElementChoice!.name,
      );
      if (!found) {
        return {
          validationStatus: 'error',
          errors: [
            { message: `Primary schema file '${definition.rootElementChoice.name}' not found in loaded schemas` },
          ],
          documentDefinition: definition,
        };
      }
      primarySchema = found;
    }

    const analysisResult = JsonSchemaAnalysisService.analyze(schemas, definition.definitionFiles);

    if (analysisResult.errors.length > 0) {
      return {
        validationStatus: 'error',
        errors: analysisResult.errors,
        warnings: analysisResult.warnings,
        documentDefinition: definition,
      };
    }

    JsonSchemaDocumentService.populateDependencyMetadata(schemas, analysisResult);

    const jsonDocument = new JsonSchemaDocument(definition);
    jsonDocument.schemaCollection.setDefinitionFiles(definition.definitionFiles || {});

    for (const schema of schemas) {
      JsonSchemaDocumentService.registerSchemaWithAliases(jsonDocument.schemaCollection, schema);
    }

    const jsonService = new JsonSchemaDocumentService(jsonDocument, primarySchema.identifier);
    jsonService.populateFieldFromSchema(jsonDocument, '', primarySchema);
    jsonService.updateFieldTypes();

    const document = jsonDocument;

    const restoration = DocumentUtilService.processOverrides(
      document,
      // JSON Schema has no element substitution, so only two of the three kinds are restored.
      { fieldTypeOverrides: definition.fieldTypeOverrides, choiceSelections: definition.choiceSelections },
      namespaceMap,
      {
        parseTypeOverride: JsonSchemaTypesService.parseTypeOverride,
        resolveSubstituteFn: () => undefined,
        strict: !canTrustStoredPaths(definition, definition.definitionFiles),
      },
    );

    const validationWarnings = [
      ...analysisResult.warnings,
      ...DocumentUtilService.describeRestorationReport(restoration),
    ];
    const validationStatus = validationWarnings.length > 0 ? 'warning' : 'success';

    return {
      validationStatus,
      warnings: validationWarnings.length > 0 ? validationWarnings : undefined,
      documentDefinition: definition,
      document,
      rootElementOptions: [],
    };
  }

  /**
   * Adds additional schema files to an existing document's schema collection.
   * This is useful when field type overrides reference types defined in additional schema files.
   * @param document - The document whose schema collection will be updated
   * @param additionalFiles - Map of file paths to file contents to add
   */
  static addSchemaFiles(document: JsonSchemaDocument, additionalFiles: Record<string, string>): void {
    const collection = document.schemaCollection;

    collection.addDefinitionFiles(additionalFiles);

    for (const [filePath, fileContent] of Object.entries(additionalFiles)) {
      try {
        const metadata = JsonSchemaDocumentUtilService.parseJsonSchema(fileContent, filePath);
        JsonSchemaDocumentService.registerSchemaWithAliases(collection, metadata);
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to add schema file "${filePath}": ${errorMessage}`);
      }
    }
  }

  /**
   * Removes a schema file from the definition and re-creates the document with updated analysis.
   * The original definition is not mutated. The returned result always contains the updated
   * {@link DocumentDefinition} even when validation fails, so callers can continue working with it
   * (e.g. adding replacement files).
   *
   * @param definition - The current document definition containing schema files
   * @param filePath - The key of the schema file to remove from {@link DocumentDefinition.definitionFiles}
   * @returns A {@link CreateJsonSchemaDocumentResult} with updated validation status, errors/warnings, and definition
   */
  static removeSchemaFile(
    definition: DocumentDefinition,
    filePath: string,
    namespaceMap: Record<string, string> = {},
  ): CreateJsonSchemaDocumentResult {
    const updatedFiles = { ...definition.definitionFiles };
    delete updatedFiles[filePath];

    const updatedDefinition = new DocumentDefinition(
      definition.documentType,
      definition.definitionType,
      definition.name,
      updatedFiles,
      definition.rootElementChoice,
      definition.fieldTypeOverrides,
      definition.choiceSelections,
      definition.fieldSubstitutions,
    );

    // Try to create the Document object. It could fail if the primary schema is the removed schema file.
    // In that case, we unset updatedDefinition.rootElementChoice and retry.
    const result = JsonSchemaDocumentService.createJsonSchemaDocument(updatedDefinition, namespaceMap);

    if (!definition.rootElementChoice) {
      // When there is no explicit primary schema, the implicit primary (schemas[0]) may have shifted
      // because the removed file was first. Clear overrides to avoid stale metadata in that case.
      const prevFirstKey = Object.keys(definition.definitionFiles ?? {})[0];
      const newFirstKey = Object.keys(updatedFiles)[0];
      if (prevFirstKey !== newFirstKey) {
        updatedDefinition.fieldTypeOverrides = [];
        updatedDefinition.choiceSelections = [];
        updatedDefinition.fieldSubstitutions = [];
        return JsonSchemaDocumentService.createJsonSchemaDocument(updatedDefinition, namespaceMap);
      }
      return result;
    }

    // If document was created successfully with explicit rootElementChoice, return it
    if (result.document) {
      return result;
    }

    if (filePath !== definition.rootElementChoice.name) {
      let removedId: string | undefined;
      try {
        removedId = JSON.parse(definition.definitionFiles?.[filePath] ?? '{}').$id;
      } catch {
        /* ignore malformed JSON */
      }
      if (removedId !== definition.rootElementChoice.name) {
        return result;
      }
    }

    updatedDefinition.rootElementChoice = undefined;
    updatedDefinition.fieldTypeOverrides = [];
    updatedDefinition.choiceSelections = [];
    updatedDefinition.fieldSubstitutions = [];
    return JsonSchemaDocumentService.createJsonSchemaDocument(updatedDefinition, namespaceMap);
  }

  private static populateDependencyMetadata(
    schemas: JsonSchemaMetadata[],
    analysisResult: JsonSchemaAnalysisReport,
  ): void {
    for (const schema of schemas) {
      const node = analysisResult.nodes.get(schema.identifier);
      if (!node) continue;

      const uniqueOutbound = new Set<string>();
      for (const edge of node.outbound) {
        if (edge.from !== edge.to) {
          uniqueOutbound.add(edge.to);
        }
      }
      schema.schemaDependencies = [...uniqueOutbound];
      schema.schemaDependents = node.inbound.map((e) => e.from);
    }
  }

  private static registerSchemaWithAliases(collection: JsonSchemaCollection, schema: JsonSchemaMetadata): void {
    collection.addJsonSchema(schema);

    const aliases: string[] = [];
    if (schema.$id && schema.$id !== schema.filePath) {
      aliases.push(schema.filePath);
    }
    const relativePath = './' + schema.filePath;
    if (relativePath !== schema.filePath) {
      aliases.push(relativePath);
    }
    if (aliases.length > 0) {
      collection.addAlias(schema.identifier, ...aliases);
    }
  }

  /** The resolved `$ref` that gave a field its typeQName, see {@link nameElectedType} */
  private readonly typeQNameRefs = new Map<JsonSchemaField, string>();

  constructor(
    private readonly jsonDocument: JsonSchemaDocument,
    private readonly primarySchemaIdentifier: string,
  ) {}

  private populateExternalTypeFragment(ref: JsonSchemaReference): void {
    const fullRef = ref.getFullReference();

    if (this.jsonDocument.namedTypeFragments[fullRef]) {
      return;
    }

    const definition = JsonSchemaDocumentUtilService.resolveJsonSchemaReference(ref);

    if (definition === undefined) {
      throw new Error(`Cannot resolve definition at ${fullRef}: Path not found`);
    }
    if (hasNoKeywords(definition)) {
      this.jsonDocument.namedTypeFragments[fullRef] = createFragmentWithoutType();
      return;
    }

    const defSchemaMeta: JsonSchemaMetadata = {
      ...definition,
      identifier: ref.getSchema().identifier,
      filePath: ref.getSchema().filePath,
      path: fullRef,
    };

    // register the fragment before building it, so that a circular reference back to it finds the key and stays a
    // lazy reference
    const fragment: JsonSchemaTypeFragment = { fields: [], namedTypeFragmentRefs: [] };
    this.jsonDocument.namedTypeFragments[fullRef] = fragment;
    Object.assign(fragment, this.doCreateFragmentFromJSONSchema(this.jsonDocument, defSchemaMeta));
  }

  /**
   * Step 1 : Populates fields into {@link JsonSchemaDocument}. If `$ref` is used in the schema,
   * {@link updateFieldTypes} has to be processed after this one to reflect the field types inherited through `$ref`.
   * This is also used to enrich field metadata with schema composition, thus it first looks for an existing field
   * and enrich it if it already exists, otherwise create a new one.
   *
   * @param isRequiredBinding - whether the `required` reached through `schema` applies to the field; false for a field
   *   declared inside an `anyOf` or `oneOf` member, see {@link updateFieldFromComposition}
   * @see updateFieldTypes
   */
  private populateFieldFromSchema(
    parent: JsonSchemaParentType,
    propName: string,
    schema: JsonSchemaMetadata,
    isRequiredBinding = true,
  ): JsonSchemaField {
    const fieldType = JsonSchemaDocumentUtilService.electFieldTypeFromSchema(schema);
    const field = this.findOrCreateField(parent, propName, fieldType);

    if (schema.$ref) {
      const ref = this.handleSchemaRef(field, schema.$ref, schema, isRequiredBinding);
      // the first declaration names the type: a later $ref doesn't rename a field that has a typeQName already
      if (field.typeQName === null) {
        this.assignRefTypeQName(field, schema.$ref);
        if (ref) this.typeQNameRefs.set(field, ref);
      }
      // a `required` next to a `$ref` applies, as since JSON schema 2019-09 and as in an allOf member or a definition
      if (isRequiredBinding) this.addRequiredFromSchema(field, schema);
    } else {
      this.assignTypeMetadata(field, schema, fieldType, isRequiredBinding);
    }

    this.populateTypeFragmentsFromDefinition(field, schema);

    if (fieldType === Types.Array) {
      this.populateArrayItems(field, schema, isRequiredBinding);
    } else if (fieldType === Types.Container) {
      this.populateObjectProperties(field, schema, isRequiredBinding);
    }

    return this.updateFieldFromComposition(field, schema, isRequiredBinding);
  }

  /**
   * Parse JSON schema `$ref` and `definitions` and populate them as {@link JsonSchemaTypeFragment}.
   * @param parent
   * @param schema
   * @private
   */
  private populateTypeFragmentsFromDefinition(parent: JsonSchemaParentType, schema: JsonSchemaMetadata) {
    const definitions = { ...schema.$defs, ...schema.definitions };
    for (const [definitionName, definitionSchema] of Object.entries(definitions)) {
      const path =
        schema.path + (schema.$defs && definitionName in schema.$defs ? '/$defs/' : '/definitions/') + definitionName;
      if (hasNoKeywords(definitionSchema)) {
        this.jsonDocument.namedTypeFragments[path] = createFragmentWithoutType();
        continue;
      }
      const definitionSchemaMeta: JsonSchemaMetadata = {
        ...definitionSchema,
        identifier: schema.identifier,
        filePath: schema.filePath,
        path: path,
      };
      this.jsonDocument.namedTypeFragments[path] = this.doCreateFragmentFromJSONSchema(parent, definitionSchemaMeta);
    }
  }

  private doCreateFragmentFromJSONSchema(
    parent: JsonSchemaParentType,
    schemaMeta: JsonSchemaMetadata,
  ): JsonSchemaTypeFragment {
    const type = JsonSchemaDocumentUtilService.electFieldTypeFromSchema(schemaMeta);

    // create a temporary field, get it populated with fragment children
    const field: JsonSchemaField = new JsonSchemaField(parent, '', type);
    if (schemaMeta.$ref) {
      this.handleSchemaRef(field, schemaMeta.$ref, schemaMeta);
    }
    field.required = [...(schemaMeta.required ?? [])];

    if (type === Types.Array) {
      this.populateArrayItems(field, schemaMeta);
    } else if (type === Types.Container) {
      this.populateObjectProperties(field, schemaMeta);
    }

    const updatedField = this.updateFieldFromComposition(field, schemaMeta);

    return {
      type: updatedField.type,
      required: updatedField.required,
      fields: updatedField.fields,
      namedTypeFragmentRefs: updatedField.namedTypeFragmentRefs,
      optionalFragmentRefs: updatedField.optionalFragmentRefs,
    };
  }

  /**
   * Populate array children from `items` if a same name field doesn't yet exist, or update the existing field.
   * @param field
   * @param schema
   * @private
   */
  private populateArrayItems(field: JsonSchemaField, schema: JsonSchemaMetadata, isRequiredBinding = true) {
    if (!schema.items) return;

    const itemsPath = schema.path + '/items';
    if (Array.isArray(schema.items)) {
      schema.items.forEach((item, index) => {
        this.populateFieldFromJSONSchemaDefinition(
          field,
          { ...schema, path: `${itemsPath}/${index}` },
          '',
          item,
          isRequiredBinding,
        );
      });
    } else {
      this.populateFieldFromJSONSchemaDefinition(
        field,
        { ...schema, path: itemsPath },
        '',
        schema.items,
        isRequiredBinding,
      );
    }

    field.fields.forEach((field) => {
      // could an array item be required?
      field.minOccurs = 0;
      field.maxOccurs = Number.MAX_SAFE_INTEGER;
    });
  }

  /**
   * A thin wrapper over {@link populateFieldFromSchema} to handle schemas without keywords. `true` and `{}` only
   * indicate the existence of the property, the details such as `type` come from the composition. `false` means the
   * property can't be there, so it creates no field.
   * @param parent
   * @param schemaContext
   * @param fieldKey
   * @param schemaDef
   * @param isRequiredBinding - see {@link populateFieldFromSchema}
   * @private
   */
  private populateFieldFromJSONSchemaDefinition(
    parent: JsonSchemaParentType,
    schemaContext: JsonSchemaMetadata,
    fieldKey: string,
    schemaDef: JSONSchema7Definition,
    isRequiredBinding = true,
  ): void {
    if (schemaDef === false) return;
    if (hasNoKeywords(schemaDef)) {
      this.findOrCreateField(parent, fieldKey, Types.AnyType);
      return;
    }

    this.populateFieldFromSchema(
      parent,
      fieldKey,
      {
        ...schemaDef,
        identifier: schemaContext.identifier,
        filePath: schemaContext.filePath,
        path: schemaContext.path,
      },
      isRequiredBinding,
    );
  }

  /**
   * Populate object children from `properties` if a same name field doesn't yet exist, or update the existing field.
   * @param field
   * @param schema
   * @private
   */
  private populateObjectProperties(field: JsonSchemaField, schema: JsonSchemaMetadata, isRequiredBinding = true) {
    if (!schema.properties) return;

    Object.entries(schema.properties).forEach(([childName, propSchemaDef]) => {
      // the property name as a JSON pointer token, so that a $ref to a definition inside it matches the path
      const pointerToken = JsonSchemaDocumentUtilService.toJsonPointerToken(childName);
      const propertySchema: JsonSchemaMetadata = { ...schema, path: `${schema.path}/properties/${pointerToken}` };
      this.populateFieldFromJSONSchemaDefinition(field, propertySchema, childName, propSchemaDef, isRequiredBinding);
    });

    field.fields.forEach((subField) => {
      subField.minOccurs = isRequiredBinding && schema.required?.includes(subField.key) ? 1 : 0;
    });
  }

  /**
   * Looks into the schema compositions - `anyOf`, `oneOf`, `allOf` - and update fields where needed.
   * For now this adds everything as fields flatly, regardless of the restriction `anyOf` and `oneOf` has.
   * Revisit this when we need to do something specific to `anyOf` and `oneOf`. Also, `not` is completely skipped
   * at this moment. If we want to do something with `not` then it would also need some change here.
   * @param field
   * @param schema
   * @param isRequiredBinding - whether the `required` of `schema` and its `allOf` members applies to the field; false
   *   inside an `anyOf` or `oneOf` member, as another member may allow the property to be absent
   */
  private updateFieldFromComposition(
    field: JsonSchemaField,
    schema: JsonSchemaMetadata,
    isRequiredBinding = true,
  ): JsonSchemaField {
    const memberSchema = (keyword: string, index: number): JsonSchemaMetadata => ({
      ...schema,
      path: `${schema.path}/${keyword}/${index}`,
    });

    let updated = schema.anyOf?.reduce(
      (current, compositionSchemaDef, index) =>
        this.doUpdateWithJSONSchemaDefinition(current, compositionSchemaDef, memberSchema('anyOf', index), false),
      field,
    );
    updated = schema.oneOf?.reduce(
      (current, compositionSchemaDef, index) =>
        this.doUpdateWithJSONSchemaDefinition(current, compositionSchemaDef, memberSchema('oneOf', index), false),
      updated ?? field,
    );
    updated = schema.allOf?.reduce((current, compositionSchemaDef, index) => {
      const updatedByMember = this.doUpdateWithJSONSchemaDefinition(
        current,
        compositionSchemaDef,
        memberSchema('allOf', index),
        isRequiredBinding,
      );
      // unlike anyOf and oneOf, every allOf member applies, so a property it requires is required
      if (isRequiredBinding && typeof compositionSchemaDef !== 'boolean' && compositionSchemaDef.required) {
        updatedByMember.required.push(...compositionSchemaDef.required);
      }
      return updatedByMember;
    }, updated ?? field);
    return updated ?? field;
  }

  private doUpdateWithJSONSchemaDefinition(
    field: JsonSchemaField,
    schemaDef: JSONSchema7Definition,
    schemaContext: JsonSchemaMetadata,
    isRequiredBinding: boolean,
  ): JsonSchemaField {
    if (hasNoKeywords(schemaDef)) return field;

    if (schemaDef.$ref) {
      this.handleSchemaRef(field, schemaDef.$ref, schemaContext, isRequiredBinding);
    }

    const schemaMeta: JsonSchemaMetadata = {
      ...schemaDef,
      identifier: schemaContext.identifier,
      filePath: schemaContext.filePath,
      path: schemaContext.path,
    };
    this.populateTypeFragmentsFromDefinition(field, schemaMeta);

    const type = JsonSchemaDocumentUtilService.electFieldTypeFromSchema(schemaMeta);
    const updatedField = this.updateFieldByType(field, type, schemaMeta, isRequiredBinding);

    return this.updateFieldFromComposition(updatedField, schemaMeta, isRequiredBinding);
  }

  /**
   * Replaces the field with one of the given type. The replacement takes over the type fragment refs of the field
   * itself rather than copies: {@link updateFieldFromComposition} may go on with the field this one replaces, so a
   * `$ref` added to either has to reach both.
   */
  private ensureFieldType(field: JsonSchemaField, type: Types): JsonSchemaField {
    if (field.type === type) return field;

    const answer = new JsonSchemaField(field.parent, field.key, type);
    field.parent.fields = field.parent.fields.map((orig) => (orig === field ? answer : orig));
    field.copyTo(answer);
    answer.namedTypeFragmentRefs = field.namedTypeFragmentRefs;
    answer.optionalFragmentRefs = field.optionalFragmentRefs;
    const typeQNameRef = this.typeQNameRefs.get(field);
    if (typeQNameRef) this.typeQNameRefs.set(answer, typeQNameRef);
    return answer;
  }

  /**
   * Registers the type fragment `ref` points to on the field.
   * @param isRequiredBinding - false for a `$ref` inside an `anyOf` or `oneOf` member: the `required` of the referenced
   *   definition then doesn't apply to the field, see {@link JsonSchemaField.optionalFragmentRefs}
   * @returns the ref as registered, or `undefined` when it doesn't resolve
   */
  private handleSchemaRef(
    field: JsonSchemaField,
    ref: string,
    schemaContext: JsonSchemaMetadata,
    isRequiredBinding = true,
  ): string | undefined {
    // a local ref points into the root of the file it's declared in, not into the subschema it's declared in; every
    // schema the document is read from is in its collection, so the file is always found
    const fileSchema = this.jsonDocument.schemaCollection.getJsonSchema(schemaContext.identifier)!;
    const resolved = JsonSchemaDocumentUtilService.createJsonSchemaReference(
      ref,
      fileSchema,
      this.jsonDocument.schemaCollection,
    );

    if (resolved) {
      // only the local refs of the primary schema are registered as they are, any other under its full reference
      const isPrimaryLocal = !resolved.isExternal() && schemaContext.identifier === this.primarySchemaIdentifier;
      const fullRef = isPrimaryLocal ? ref : resolved.getFullReference();
      field.addFragmentRef(fullRef, isRequiredBinding);

      if (!isPrimaryLocal && !this.jsonDocument.namedTypeFragments[fullRef]) {
        this.populateExternalTypeFragment(resolved);
      }
      return fullRef;
    }
    return undefined;
  }

  private updateFieldByType(
    field: JsonSchemaField,
    type: Types,
    schemaMeta: JsonSchemaMetadata,
    isRequiredBinding: boolean,
  ): JsonSchemaField {
    let updatedField = field;

    if (type === Types.Array) {
      updatedField = this.ensureFieldType(updatedField, Types.Array);
      this.populateArrayItems(updatedField, schemaMeta, isRequiredBinding);
    } else if (type === Types.Container && updatedField.type !== Types.Array) {
      updatedField = this.ensureFieldType(updatedField, Types.Container);
      this.populateObjectProperties(updatedField, schemaMeta, isRequiredBinding);
    } else if (updatedField.type === Types.AnyType) {
      updatedField = this.ensureFieldType(updatedField, type);
    }

    return updatedField;
  }

  private findOrCreateField(parent: JsonSchemaParentType, propName: string, fieldType: Types): JsonSchemaField {
    let field = parent.fields.find((f) => f.key === propName);

    if (!field) {
      field = new JsonSchemaField(parent, propName, fieldType);
      parent.fields.push(field);
      this.jsonDocument.totalFieldCount++;
    } else if (field.type === Types.AnyType && fieldType !== Types.AnyType) {
      field = this.ensureFieldType(field, fieldType);
    }

    return field;
  }

  private assignRefTypeQName(field: JsonSchemaField, ref: string): void {
    const refQName = new QName(null, ref);
    field.typeQName = refQName;
  }

  private assignTypeMetadata(
    field: JsonSchemaField,
    schema: JsonSchemaMetadata,
    schemaType: Types,
    isRequiredBinding: boolean,
  ): void {
    // a later declaration of another type doesn't change the field type, so it mustn't change the typeQName either
    if (schema.type && field.type === schemaType) {
      const typeArray = Array.isArray(schema.type) ? schema.type : [schema.type];
      // a type list elects its field type by precedence, not by position
      const typeString =
        typeArray.find((t) => JsonSchemaTypesService.mapTypeStringToEnum(t) === schemaType) ?? typeArray[0];
      const typeQName = new QName(null, typeString);
      field.typeQName = typeQName;
    }

    if (isRequiredBinding) this.addRequiredFromSchema(field, schema);

    if (schema.description) {
      field.description = schema.description;
    }
  }

  private addRequiredFromSchema(field: JsonSchemaField, schema: JsonSchemaMetadata): void {
    if (schema.required) {
      field.required.push(...schema.required);
    }
  }

  /**
   * Step 2 : Walks through the {@link JsonSchemaDocument} field tree and {@link JsonSchemaDocument.namedTypeFragments},
   * and then resolves `type` through `$ref`. The type a field or fragment gets from its own declarations and the types
   * of the definitions its `$ref`s point to elect one by precedence, see {@link traverseFieldType}.
   * Fields and type fragments have to be populated with {@link populateFieldFromSchema} before this one is processed.
   *
   * @see populateFieldFromSchema
   */
  private updateFieldTypes() {
    const updatedFragmentEntries = Object.entries(this.jsonDocument.namedTypeFragments).map(([ref, fragment]) => {
      const updated = this.doUpdateFieldType(fragment);
      return [ref, updated];
    });
    this.jsonDocument.namedTypeFragments = Object.fromEntries(updatedFragmentEntries);

    const updatedFields = this.jsonDocument.fields.map((field) => this.doUpdateFieldType(field));
    this.jsonDocument.fields = updatedFields as JsonSchemaField[];
  }

  private doUpdateFieldType(
    fragment: JsonSchemaField | JsonSchemaTypeFragment,
  ): JsonSchemaField | JsonSchemaTypeFragment {
    const traversedType = this.traverseFieldType(fragment);
    this.dropRefsOfOtherTypes(fragment, traversedType);
    let updatedFragment = fragment;
    if (fragment instanceof JsonSchemaField) {
      const field = this.ensureFieldType(fragment, traversedType);
      this.nameElectedType(field, traversedType);
      updatedFragment = field;
    } else if (fragment.type !== undefined || traversedType !== Types.AnyType) {
      // a fragment that allows any value stays without a type, so that expanding a typed field doesn't replace its type
      updatedFragment.type = traversedType;
    }

    updatedFragment.fields = updatedFragment.fields.map((field) => this.doUpdateFieldType(field)) as JsonSchemaField[];

    if (updatedFragment.type === Types.Array) {
      updatedFragment.fields.forEach((subField) => {
        // could an array item be required?
        subField.minOccurs = 0;
        subField.maxOccurs = Number.MAX_SAFE_INTEGER;
      });
    } else if (updatedFragment.type === Types.Container) {
      // the referenced definitions are complete now, so their required properties apply; they aren't stored on the
      // field, as a field type override replaces its refs and the children then take the required of the new ones
      const required = bindingRequiredOf(updatedFragment, this.jsonDocument.namedTypeFragments);
      updatedFragment.fields.forEach((subField) => {
        subField.minOccurs = required.includes(subField.key) ? 1 : 0;
        subField.maxOccurs = 1;
      });
    }

    return updatedFragment;
  }

  /**
   * Gives a field whose typeQName names a type that lost the election ({@link traverseFieldType}) the name of its first
   * `$ref` of the elected type, so that the name and the type agree, e.g. for the tuple items
   * `[{ type: 'string' }, { $ref: '#/definitions/Model' }]`.
   */
  private nameElectedType(field: JsonSchemaField, type: Types): void {
    const typeName = field.typeQName?.getLocalPart();
    if (!typeName) return;

    const typeQNameRef = this.typeQNameRefs.get(field);
    const namesElectedType = typeQNameRef
      ? field.namedTypeFragmentRefs.includes(typeQNameRef)
      : JsonSchemaTypesService.mapTypeStringToEnum(typeName) === type;
    if (namesElectedType) return;

    const electedRef = field.namedTypeFragmentRefs.find((ref) => {
      const referenced = this.jsonDocument.namedTypeFragments[ref];
      return referenced !== undefined && this.traverseFieldType(referenced) === type;
    });
    if (electedRef) {
      this.assignRefTypeQName(field, electedRef);
      this.typeQNameRefs.set(field, electedRef);
    }
  }

  /**
   * Drops the `$ref`s to definitions of a lower type than the one the field or type fragment got elected: such a ref,
   * as in the second item of a tuple, would otherwise switch the type when the field is expanded. A `$ref` to a
   * definition of the same type, or of no type, still adds to it.
   * @param type - the type elected for `holder` by {@link traverseFieldType}
   */
  private dropRefsOfOtherTypes(holder: JsonSchemaField | JsonSchemaTypeFragment, type: Types): void {
    if (type === Types.AnyType) return;
    const isOtherType = (ref: string) => {
      const referenced = this.jsonDocument.namedTypeFragments[ref];
      if (!referenced) return false;
      const referencedType = this.traverseFieldType(referenced);
      return referencedType !== Types.AnyType && referencedType !== type;
    };
    const otherTypeRefs = holder.namedTypeFragmentRefs.filter(isOtherType);
    if (otherTypeRefs.length === 0) return;
    holder.namedTypeFragmentRefs = holder.namedTypeFragmentRefs.filter((ref) => !otherTypeRefs.includes(ref));
    holder.optionalFragmentRefs = holder.optionalFragmentRefs?.filter((ref) => !otherTypeRefs.includes(ref));
  }

  /**
   * The type of a field or type fragment: its own type and the types of the definitions its `$ref`s point to elect one
   * by the precedence of a type list ({@link JsonSchemaDocumentUtilService.electFieldType}). So a union gets the same
   * type whatever the order of its members and whether they are inline or `$ref`s, e.g. an object for
   * `anyOf: [{ type: 'string' }, { $ref: '#/definitions/Model' }]`, so that `Model`'s properties can be mapped.
   * @param visitedRefs - the refs followed already, so that a cycle through `$ref`s ends
   */
  private traverseFieldType(
    fragment: JsonSchemaField | JsonSchemaTypeFragment,
    visitedRefs = new Set<string>(),
  ): Types {
    const types = [fragment.type];
    for (const ref of fragment.namedTypeFragmentRefs) {
      const subFragment = this.jsonDocument.namedTypeFragments[ref];
      if (!subFragment || visitedRefs.has(ref)) continue;
      visitedRefs.add(ref);
      types.push(this.traverseFieldType(subFragment, visitedRefs));
    }

    return JsonSchemaDocumentUtilService.electFieldType(types);
  }
}
