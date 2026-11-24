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
import { expect } from 'chai';
import * as vscode from 'vscode';
import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';
import {
	CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR,
	CAMEL_LSP_YAML_SCHEMA_URI,
	CAMEL_LSP_YAML_STRUCTURE_SCHEMA,
	CamelLspYamlSchemaContributor,
	SCHEMASTORE_CAMEL_YAML_DSL_SCHEMA_URI,
	YAML_EXTENSION_ID,
	YamlExtensionApi,
} from '../../lsp/CamelLspYamlSchemaContributor';

/** A contributor registered with the fake YAML extension. */
interface Contributor {
	requestSchema: (resource: string) => string | undefined;
	requestSchemaContent: (uri: string) => string;
}

/**
 * The API of the YAML extension, which keeps one contributor of each name, and asks the contributor named after the
 * scheme of a schema for its content.
 */
class FakeYamlExtensionApi implements YamlExtensionApi {
	readonly contributors = new Map<string, Contributor>();

	registerContributor(schema: string, requestSchema: Contributor['requestSchema'], requestSchemaContent: Contributor['requestSchemaContent']): boolean {
		if (this.contributors.has(schema)) {
			return false;
		}
		this.contributors.set(schema, { requestSchema, requestSchemaContent });
		return true;
	}

	requestCustomSchema(resource: string): string[] {
		return [...this.contributors.values()].map((contributor) => contributor.requestSchema(resource)).filter((uri): uri is string => !!uri);
	}

	requestCustomSchemaContent(uri: string): string | undefined {
		return this.contributors.get(vscode.Uri.parse(uri).scheme)?.requestSchemaContent(uri);
	}
}

/** @returns the keys of a schema and of all the schemas in it */
function keysOf(schema: unknown): string[] {
	if (typeof schema !== 'object' || schema === null) {
		return [];
	}
	return Object.entries(schema).flatMap(([key, value]) => [key, ...keysOf(value)]);
}

suite('CamelLspYamlSchemaContributor', () => {
	const originalTextDocuments = Object.getOwnPropertyDescriptor(vscode.workspace, 'textDocuments');
	const originalOnDidOpenTextDocument = vscode.workspace.onDidOpenTextDocument;
	const originalOnDidChangeExtensions = Object.getOwnPropertyDescriptor(vscode.extensions, 'onDidChange');
	const originalGetExtension = vscode.extensions.getExtension;
	const originalLogError = KaotoOutputChannel.logError;
	const originalLogWarning = KaotoOutputChannel.logWarning;

	const documentOf = (filePath: string, languageId = 'yaml') => ({ uri: vscode.Uri.file(filePath), languageId }) as unknown as vscode.TextDocument;
	const route = documentOf('/project/route.camel.yaml');
	const otherRoute = documentOf('/project/other.camel.yaml');
	const kamelet = documentOf('/project/source.kamelet.yaml');
	const xmlRoute = documentOf('/project/route.camel.xml', 'xml');
	const ymlRoute = documentOf('/project/route.camel.yml');
	const deployment = documentOf('/project/k8s/deployment.yaml');

	let openDocuments: vscode.TextDocument[];
	let openListeners: ((document: vscode.TextDocument) => void)[];
	let extensionListeners: (() => void)[];
	let isServerAvailable: boolean;
	let isYamlExtensionInstalled: boolean;
	let activations: number;
	let activation: () => Promise<YamlExtensionApi | undefined>;
	let api: FakeYamlExtensionApi;
	let errors: string[];
	let warnings: string[];
	let contributor: CamelLspYamlSchemaContributor;
	let contributorListeners: vscode.Disposable | undefined;

	const listenTo =
		<T>(listeners: T[]) =>
		(listener: T) => {
			listeners.push(listener);
			return new vscode.Disposable(() => listeners.splice(listeners.indexOf(listener), 1));
		};
	const open = (document: vscode.TextDocument) => {
		openDocuments.push(document);
		openListeners.forEach((listener) => listener(document));
	};
	const changeExtensions = () => extensionListeners.forEach((listener) => listener());
	const registerWhileRoutesAreOpen = () => {
		contributorListeners = contributor.registerWhileRoutesAreOpen();
	};
	// the YAML extension is activated and the schema registered in the background
	const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
	const schemaUrisOf = (document: vscode.TextDocument) => api.requestCustomSchema(document.uri.toString());
	const schemaContent = () => JSON.parse(api.requestCustomSchemaContent(CAMEL_LSP_YAML_SCHEMA_URI) ?? 'null');

	setup(() => {
		openDocuments = [];
		openListeners = [];
		extensionListeners = [];
		isServerAvailable = true;
		isYamlExtensionInstalled = true;
		activations = 0;
		api = new FakeYamlExtensionApi();
		activation = () => Promise.resolve(api);
		errors = [];
		warnings = [];
		Object.defineProperty(vscode.workspace, 'textDocuments', { get: () => openDocuments, configurable: true });
		Object.defineProperty(vscode.workspace, 'onDidOpenTextDocument', { value: listenTo(openListeners), configurable: true });
		Object.defineProperty(vscode.extensions, 'onDidChange', { value: listenTo(extensionListeners), configurable: true });
		Object.defineProperty(vscode.extensions, 'getExtension', {
			value: (id: string) => {
				if (id !== YAML_EXTENSION_ID) {
					return originalGetExtension(id);
				}
				const activate = () => {
					activations++;
					return activation();
				};
				return isYamlExtensionInstalled ? { activate } : undefined;
			},
			configurable: true,
		});
		KaotoOutputChannel.logError = (message: string) => {
			errors.push(message);
		};
		KaotoOutputChannel.logWarning = (message: string) => {
			warnings.push(message);
		};
		contributor = new CamelLspYamlSchemaContributor(() => isServerAvailable);
	});

	teardown(() => {
		contributorListeners?.dispose();
		contributorListeners = undefined;
		Object.defineProperty(vscode.workspace, 'textDocuments', originalTextDocuments!);
		Object.defineProperty(vscode.workspace, 'onDidOpenTextDocument', { value: originalOnDidOpenTextDocument, configurable: true });
		Object.defineProperty(vscode.extensions, 'onDidChange', originalOnDidChangeExtensions!);
		Object.defineProperty(vscode.extensions, 'getExtension', { value: originalGetExtension, configurable: true });
		KaotoOutputChannel.logError = originalLogError;
		KaotoOutputChannel.logWarning = originalLogWarning;
	});

	test('starts no YAML extension while no Camel route in YAML is open', async () => {
		openDocuments = [kamelet, xmlRoute, ymlRoute];

		registerWhileRoutesAreOpen();
		open(deployment);
		changeExtensions();
		await settle();

		expect(activations).to.equal(0);
		expect(api.contributors).to.be.empty;
	});

	test('starts no YAML extension for a Camel route open in another language mode', async () => {
		openDocuments = [documentOf('/project/route.camel.yaml', 'plaintext')];

		registerWhileRoutesAreOpen();
		open(documentOf('/project/other.camel.yaml', 'plaintext'));
		await settle();

		expect(activations).to.equal(0);
	});

	test('registers the schema once, when the first Camel route in YAML opens', async () => {
		registerWhileRoutesAreOpen();
		await settle();
		expect(activations, 'no route open').to.equal(0);

		open(route);
		open(otherRoute);
		changeExtensions();
		await settle();

		expect(activations).to.equal(1);
		expect([...api.contributors.keys()]).to.deep.equal([CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR]);
		expect(errors).to.be.empty;
		expect(warnings).to.be.empty;
	});

	test('registers the schema for a Camel route in YAML that is already open', async () => {
		openDocuments = [route];

		registerWhileRoutesAreOpen();
		await settle();

		expect([...api.contributors.keys()]).to.deep.equal([CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR]);
	});

	test('registers the schema once the YAML extension is installed', async () => {
		isYamlExtensionInstalled = false;
		openDocuments = [route];
		registerWhileRoutesAreOpen();
		await settle();
		expect(api.contributors, 'without the YAML extension').to.be.empty;

		isYamlExtensionInstalled = true;
		changeExtensions();
		await settle();

		expect(schemaUrisOf(route)).to.deep.equal([CAMEL_LSP_YAML_SCHEMA_URI]);
	});

	test('gives the schema to the open Camel routes in YAML only', async () => {
		openDocuments = [route, kamelet, xmlRoute, ymlRoute, deployment];
		registerWhileRoutesAreOpen();
		await settle();

		expect(schemaUrisOf(route)).to.deep.equal([CAMEL_LSP_YAML_SCHEMA_URI]);
		expect(schemaUrisOf(kamelet), 'Kamelet').to.be.empty;
		expect(schemaUrisOf(xmlRoute), 'route in XML').to.be.empty;
		expect(schemaUrisOf(ymlRoute), '.camel.yml file, which Camel does not load').to.be.empty;
		expect(schemaUrisOf(deployment), 'other YAML file').to.be.empty;
		expect(schemaUrisOf(documentOf('/project/closed.camel.yaml')), 'route that is not open').to.be.empty;
	});

	test('gives no schema while the Camel Language Server is disabled or failed', async () => {
		openDocuments = [route];
		registerWhileRoutesAreOpen();
		await settle();

		isServerAvailable = false;
		expect(schemaUrisOf(route), 'server disabled or failed').to.be.empty;

		isServerAvailable = true;
		expect(schemaUrisOf(route), 'server back').to.deep.equal([CAMEL_LSP_YAML_SCHEMA_URI]);
	});

	test('gives the structure of the routes while the server checks them, the Camel YAML DSL schema of SchemaStore otherwise', async () => {
		openDocuments = [route];
		registerWhileRoutesAreOpen();
		await settle();

		expect(schemaContent(), 'server checks the routes').to.deep.equal(CAMEL_LSP_YAML_STRUCTURE_SCHEMA);

		// a yaml.schemas setting written by the status bar item of the YAML extension still names the schema
		isServerAvailable = false;
		expect(schemaContent(), 'server disabled or failed').to.deep.equal({ $ref: SCHEMASTORE_CAMEL_YAML_DSL_SCHEMA_URI });
	});

	test('keeps the structure schema out of the hovers and completions of the YAML extension', () => {
		const keys = keysOf(CAMEL_LSP_YAML_STRUCTURE_SCHEMA);

		// a title shows in the hover of each key, and properties, enum, default and examples are completed
		expect(keys.filter((key) => ['title', 'description', 'markdownDescription', 'properties', 'enum', 'default', 'examples'].includes(key))).to.be.empty;
	});

	test('logs an error when the YAML extension fails to activate', async () => {
		activation = () => Promise.reject(new Error('activation failed'));
		openDocuments = [route];

		registerWhileRoutesAreOpen();
		await settle();

		expect(errors).to.deep.equal(['Could not give the YAML extension the schema of the Camel routes']);
	});

	test('logs a warning when the YAML extension has no registerContributor API', async () => {
		activation = () => Promise.resolve(undefined);
		openDocuments = [route];

		registerWhileRoutesAreOpen();
		await settle();

		expect(warnings).to.have.lengthOf(1);
		expect(warnings[0]).to.contain('registerContributor');
	});

	test('logs a warning when another contributor has the name', async () => {
		api.registerContributor(
			CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR,
			() => undefined,
			() => '{}',
		);
		openDocuments = [route];

		registerWhileRoutesAreOpen();
		await settle();

		expect(warnings).to.have.lengthOf(1);
		expect(warnings[0]).to.contain(CAMEL_LSP_YAML_SCHEMA_CONTRIBUTOR);
		expect(schemaUrisOf(route)).to.be.empty;
	});
});
