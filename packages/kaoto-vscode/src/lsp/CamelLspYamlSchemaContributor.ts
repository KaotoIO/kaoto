/**
 * Copyright 2026 Red Hat, Inc. and/or its affiliates.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *        http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import * as vscode from 'vscode';
import { KAOTO_LSP_ENABLED_SETTING_ID } from '../constants';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { isCamelLspYamlRoute } from './CamelLspDocumentFilter';

/** The Red Hat YAML extension, which checks Camel routes with the Camel YAML DSL schema of SchemaStore. */
export const YAML_EXTENSION_ID = 'redhat.vscode-yaml';

/** The name of the contributor and the scheme of its schema: the YAML extension asks the contributor of that name for the content. */
export const CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR = 'kaoto-camel-lsp';

/** The schema that Kaoto gives the YAML extension for the Camel routes in YAML. */
export const CAMEL_LSP_YAML_SCHEMA_URI = `${CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR}://schemas/camel-route.json`;

/** The Camel YAML DSL schema that the YAML extension gets from SchemaStore for the Camel routes. */
export const SCHEMASTORE_CAMEL_YAML_DSL_SCHEMA_URI =
	'https://raw.githubusercontent.com/apache/camel/main/dsl/camel-yaml-dsl/camel-yaml-dsl/src/generated/resources/schema/camelYamlDsl.json';

/** A from has steps; the server checks the rest of it, its uri for example. */
const FROM_WITH_STEPS = { type: 'object', required: ['steps'] };

/**
 * The schema of the Camel routes in YAML while the Camel Language Server checks them: it keeps only the structure that the
 * server does not check. The file and every steps are lists of one-key items, a from has steps, a route has a from. A
 * steps key in a map of the user's own, such as parameters or properties, is no list of steps.
 *
 * It has no title: the YAML extension shows the title of a schema in the hover of every key that the schema covers, next
 * to the hover of the server, and this schema covers every key. The YAML extension shows the URI of the schema instead.
 */
export const CAMEL_LSP_YAML_STRUCTURE_SCHEMA = {
	$schema: 'http://json-schema.org/draft-07/schema#',
	$comment: `Kaoto checks Camel routes with the Camel Language Server. This schema keeps only the structure that the server does not check. Set ${KAOTO_LSP_ENABLED_SETTING_ID} to false to check the routes with the schema of the YAML extension again.`,
	type: 'array',
	items: {
		type: 'object',
		maxProperties: 1,
		allOf: [{ $ref: '#/definitions/node' }],
		patternProperties: {
			'^from$': FROM_WITH_STEPS,
			'^route$': { $ref: '#/definitions/route' },
			'^routeTemplate$': {
				patternProperties: {
					'^from$': FROM_WITH_STEPS,
					'^route$': { $ref: '#/definitions/route' },
				},
			},
		},
	},
	definitions: {
		route: {
			type: 'object',
			required: ['from'],
			patternProperties: {
				'^from$': FROM_WITH_STEPS,
			},
		},
		// any value: patternProperties instead of properties, so that the YAML extension completes no key
		node: {
			patternProperties: {
				'^steps$': {
					type: 'array',
					items: { type: 'object', maxProperties: 1, allOf: [{ $ref: '#/definitions/node' }] },
				},
				'^(parameters|properties|constructors|experts|evaluation|criteria)$': {},
			},
			additionalProperties: { $ref: '#/definitions/node' },
			items: { $ref: '#/definitions/node' },
		},
	},
};

/**
 * The schema of the Camel routes in YAML while the server does not check them: the Camel YAML DSL schema of SchemaStore,
 * for a route that a `yaml.schemas` setting maps to {@link CAMEL_LSP_YAML_SCHEMA_URI}. The status bar item of the YAML
 * extension writes such a setting when this schema is picked there.
 */
export const CAMEL_YAML_DSL_SCHEMA_REFERENCE = { $ref: SCHEMASTORE_CAMEL_YAML_DSL_SCHEMA_URI };

/** The part of the API of the YAML extension that Kaoto calls. */
export interface YamlExtensionApi {
	/**
	 * Registers a contributor that the YAML extension asks for the schema of each file that it checks, completes or hovers.
	 * @returns false when a contributor of that name is registered already
	 */
	registerContributor(schema: string, requestSchema: (resource: string) => string | undefined, requestSchemaContent: (uri: string) => string): boolean;
}

/**
 * Gives the YAML extension a schema that checks only the structure of the Camel routes in YAML while the Camel Language
 * Server checks them: otherwise the YAML extension checks these routes with the Camel YAML DSL schema of SchemaStore too,
 * and their problems, completions and hovers come twice. While the server is disabled or failed, the routes keep the
 * schema of the YAML extension.
 *
 * A contributor wins over the schemas set in the settings of the YAML extension, not over a `$schema` key or a
 * `# yaml-language-server: $schema=` comment in the file. The YAML extension asks it for each check, completion and
 * hover, and checks the open files again when a setting changes, so a change of `kaoto.lsp.enabled` applies without a
 * reload. When the server fails or starts after the YAML extension checked a route, the problems of the route follow at
 * its next edit, or at the next change of a setting.
 */
export class CamelLspYamlSchemaContributor {
	/** Whether the registration with the YAML extension started: it happens once, also when it fails. */
	private hasStartedRegistration = false;
	private readonly structureSchemaContent = JSON.stringify(CAMEL_LSP_YAML_STRUCTURE_SCHEMA);
	private readonly camelYamlDslSchemaContent = JSON.stringify(CAMEL_YAML_DSL_SCHEMA_REFERENCE);

	/**
	 * @param isServerAvailable tells whether the Camel Language Server checks the Camel routes: it is enabled, and it did
	 * not fail
	 */
	constructor(private readonly isServerAvailable: () => boolean) {}

	/**
	 * Registers the schema with the YAML extension once a Camel route is open in the YAML language mode: at once, when such
	 * a route opens, or when an extension is installed or enabled. It also registers while the server is disabled, as a
	 * `yaml.schemas` setting can name the schema, whose content comes from here.
	 * @returns the listeners, to dispose of with the extension
	 */
	registerWhileRoutesAreOpen(): vscode.Disposable {
		const listeners = vscode.Disposable.from(
			vscode.workspace.onDidOpenTextDocument((document) => {
				if (isRouteInYamlMode(document)) {
					this.registerForOpenRoutes();
				}
			}),
			// the YAML extension, installed or enabled while a Camel route is open, checks that route too
			vscode.extensions.onDidChange(() => this.registerForOpenRoutes()),
		);
		this.registerForOpenRoutes();
		return listeners;
	}

	/**
	 * Registers the schema with the YAML extension, once, while a Camel route is open in the YAML language mode: the YAML
	 * extension starts for that route anyway, and Kaoto starts it in no other window.
	 */
	private registerForOpenRoutes(): void {
		if (this.hasStartedRegistration || !vscode.workspace.textDocuments.some((document) => isRouteInYamlMode(document))) {
			return;
		}
		const yamlExtension = vscode.extensions.getExtension<YamlExtensionApi | undefined>(YAML_EXTENSION_ID);
		if (!yamlExtension) {
			return;
		}
		this.hasStartedRegistration = true;
		Promise.resolve(yamlExtension.activate())
			.then((api) => this.register(api))
			.catch((error) => KaotoOutputChannel.logError('Could not give the YAML extension the schema of the Camel routes', error));
	}

	private register(api: YamlExtensionApi | undefined): void {
		if (typeof api?.registerContributor !== 'function') {
			KaotoOutputChannel.logWarning('The YAML extension has no registerContributor API: it checks the Camel routes with its Camel schema too.');
			return;
		}
		const isAccepted = api.registerContributor(
			CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR,
			(resource) => this.requestSchemaUri(resource),
			() => this.requestSchemaContent(),
		);
		if (isAccepted) {
			KaotoOutputChannel.logInfo('The YAML extension leaves the Camel routes to the Camel Language Server while the server checks them.');
		} else {
			KaotoOutputChannel.logWarning(`The YAML extension has another schema contributor named ${CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR}.`);
		}
	}

	/**
	 * @param resource the URI of the file, as the YAML extension gives it
	 * @returns the URI of the schema for an open Camel route in YAML while the server checks the routes, none for the other
	 * files
	 */
	private requestSchemaUri(resource: string): string | undefined {
		if (!this.isServerAvailable()) {
			return undefined;
		}
		// the YAML extension matches its documents the same way
		const document = vscode.workspace.textDocuments.find((textDocument) => textDocument.uri.toString() === resource);
		return document && isCamelLspYamlRoute(document) ? CAMEL_LSP_YAML_SCHEMA_URI : undefined;
	}

	/**
	 * @returns the content of the schema: the structure only while the server checks the routes, the Camel YAML DSL schema
	 * of SchemaStore otherwise, for a `yaml.schemas` setting that names the schema while the server is disabled or failed
	 */
	private requestSchemaContent(): string {
		return this.isServerAvailable() ? this.structureSchemaContent : this.camelYamlDslSchemaContent;
	}
}

/**
 * @returns whether the document is a Camel route in YAML in the YAML language mode, which starts the YAML extension
 */
function isRouteInYamlMode(document: vscode.TextDocument): boolean {
	return document.languageId === 'yaml' && isCamelLspYamlRoute(document);
}
