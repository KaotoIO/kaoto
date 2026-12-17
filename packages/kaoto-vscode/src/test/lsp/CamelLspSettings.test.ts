/**
 * Copyright 2025 Red Hat, Inc. and/or its affiliates.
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
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';
import { KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID, KAOTO_LSP_EXTRA_COMPONENTS_SETTING_ID } from '../../constants';
import {
	CamelLspSettings,
	readCamelLspSettings,
	toCamelLspRuntimeProvider,
	toCamelLspSettings,
	toLocalKameletDirectories,
	toWorkspaceFolderLocalKameletDirectories,
} from '../../lsp/CamelLspSettings';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { resolvePathsForFile } from '../../utils/Path';
import { initializeKaotoCatalogService, preserveKaotoCatalogServiceInstance } from '../utils/TestSetup';

suite('CamelLspSettings', () => {
	const EXTRA_COMPONENTS = [{ component: { kind: 'component', scheme: 'acme', syntax: 'acme:name' }, properties: {} }];
	/** The default of kaoto.localKameletDirectories. */
	const DEFAULT_LOCAL_KAMELET_DIRECTORIES = ['./kamelets'];

	const mainCatalog: CatalogLibraryEntry = {
		name: 'Camel Main 4.23.0',
		version: '4.23.0',
		runtime: 'Main',
		fileName: 'camel-main/4.23.0/index.json',
		camelCatalogVersion: '4.23.0',
		executorVersion: '4.23.0',
	};

	const quarkusCatalog: CatalogLibraryEntry = {
		name: 'Camel Quarkus 3.40.0',
		version: '3.40.0',
		runtime: 'Quarkus',
		fileName: 'camel-quarkus/3.40.0/index.json',
		camelCatalogVersion: '4.22.1',
		executorVersion: '4.22.1',
		runtimeProviderVersion: '3.40.0',
	};

	suite('toCamelLspRuntimeProvider', () => {
		test('maps the runtimes of the Kaoto catalogs', () => {
			expect(toCamelLspRuntimeProvider('Main')).to.equal('DEFAULT');
			expect(toCamelLspRuntimeProvider('Quarkus')).to.equal('QUARKUS');
			expect(toCamelLspRuntimeProvider('Spring Boot')).to.equal('SPRINGBOOT');
		});

		test('ignores the case', () => {
			expect(toCamelLspRuntimeProvider('quarkus')).to.equal('QUARKUS');
			expect(toCamelLspRuntimeProvider('spring boot')).to.equal('SPRINGBOOT');
		});

		test('maps any other runtime to DEFAULT', () => {
			expect(toCamelLspRuntimeProvider('Camel Main')).to.equal('DEFAULT');
			expect(toCamelLspRuntimeProvider('Unknown')).to.equal('DEFAULT');
		});
	});

	suite('toCamelLspSettings', () => {
		test('sends the Camel version of a Main catalog, without a runtime provider version', () => {
			expect(toCamelLspSettings({ ...mainCatalog, runtimeProviderVersion: '4.23.0' })).to.deep.equal({
				camel: {
					'Camel catalog version': '4.23.0',
					'Camel catalog runtime provider': 'DEFAULT',
				},
			});
		});

		test('sends the Camel version of a Quarkus catalog, not its Camel Quarkus version, and the Camel Quarkus version', () => {
			expect(toCamelLspSettings(quarkusCatalog)).to.deep.equal({
				camel: {
					'Camel catalog version': '4.22.1',
					'Camel catalog runtime provider': 'QUARKUS',
					'Camel catalog runtime provider version': '3.40.0',
				},
			});
		});

		test('sends the Camel version and the Camel Spring Boot version of a Red Hat Spring Boot catalog, which differ', () => {
			// as in @kaoto/camel-catalog 0.10.8
			const catalog: CatalogLibraryEntry = {
				name: 'Camel Spring Boot 4.18.3.redhat-00006',
				version: '4.18.3.redhat-00006',
				runtime: 'Spring Boot',
				fileName: 'camel-springboot/4.18.3.redhat-00006/index.json',
				camelCatalogVersion: '4.18.3.redhat-00005',
				executorVersion: '4.18.3.redhat-00005',
				runtimeProviderVersion: '4.18.3.redhat-00006',
			};

			expect(toCamelLspSettings(catalog)).to.deep.equal({
				camel: {
					'Camel catalog version': '4.18.3.redhat-00005',
					'Camel catalog runtime provider': 'SPRINGBOOT',
					'Camel catalog runtime provider version': '4.18.3.redhat-00006',
				},
			});
		});

		test('sends the version of a catalog without a Camel version', () => {
			expect(toCamelLspSettings({ ...mainCatalog, camelCatalogVersion: '' }).camel['Camel catalog version']).to.equal('4.23.0');
		});

		// the indexes of @kaoto/camel-catalog before 0.4.8, which kaoto.catalog.url can point to, have neither version
		test('sends no Camel version for a Quarkus catalog without one, and its version as the Camel Quarkus version', () => {
			const catalog: CatalogLibraryEntry = {
				name: 'Camel Quarkus 3.20.4',
				version: '3.20.4',
				runtime: 'Quarkus',
				fileName: 'camel-quarkus/3.20.4/index.json',
			};

			expect(toCamelLspSettings(catalog)).to.deep.equal({
				camel: {
					'Camel catalog runtime provider': 'QUARKUS',
					'Camel catalog runtime provider version': '3.20.4',
				},
			});
		});

		test('sends the version of a Spring Boot catalog without camelCatalogVersion and runtimeProviderVersion as both', () => {
			const catalog: CatalogLibraryEntry = {
				name: 'Camel Spring Boot 4.14.7',
				version: '4.14.7',
				runtime: 'Spring Boot',
				fileName: 'camel-springboot/4.14.7/index.json',
			};

			expect(toCamelLspSettings(catalog)).to.deep.equal({
				camel: {
					'Camel catalog version': '4.14.7',
					'Camel catalog runtime provider': 'SPRINGBOOT',
					'Camel catalog runtime provider version': '4.14.7',
				},
			});
		});

		test('sends no catalog for a Citrus catalog, so that the server keeps its bundled one', () => {
			const catalog: CatalogLibraryEntry = {
				name: 'Citrus 5.1.0',
				version: '5.1.0',
				runtime: 'Citrus',
				fileName: 'citrus/5.1.0/index.json',
				camelCatalogVersion: '5.1.0',
			};

			expect(toCamelLspSettings(catalog)).to.deep.equal({ camel: {} });
		});

		test('sends no catalog without a selected catalog', () => {
			expect(toCamelLspSettings(undefined)).to.deep.equal({ camel: {} });
		});

		test('sends the extra components', () => {
			expect(toCamelLspSettings(mainCatalog, EXTRA_COMPONENTS).camel['extra-components']).to.deep.equal(EXTRA_COMPONENTS);
			expect(toCamelLspSettings(undefined, EXTRA_COMPONENTS)).to.deep.equal({ camel: { 'extra-components': EXTRA_COMPONENTS } });
		});

		test('sends no extra components when there are none', () => {
			expect(toCamelLspSettings(mainCatalog, null).camel).to.not.have.property('extra-components');
			expect(toCamelLspSettings(mainCatalog, undefined).camel).to.not.have.property('extra-components');
			expect(toCamelLspSettings(mainCatalog, []).camel).to.not.have.property('extra-components');
		});

		// the server fails its whole catalog on one of these
		test('sends only the extra components that describe a component with a scheme', () => {
			const malformed = ['acme', null, { scheme: 'acme', syntax: 'acme:name' }, { component: { kind: 'component', syntax: 'acme:name' } }];

			expect(toCamelLspSettings(mainCatalog, [...malformed, ...EXTRA_COMPONENTS]).camel['extra-components']).to.deep.equal(EXTRA_COMPONENTS);
			expect(toCamelLspSettings(mainCatalog, malformed).camel).to.not.have.property('extra-components');
		});

		test('sends the local Kamelet directories', () => {
			expect(toCamelLspSettings(mainCatalog, null, ['./kamelets']).camel['local-kamelet-directories']).to.deep.equal(['./kamelets']);
			expect(toCamelLspSettings(undefined, null, ['./kamelets'])).to.deep.equal({ camel: { 'local-kamelet-directories': ['./kamelets'] } });
		});

		test('sends no local Kamelet directories when there are none', () => {
			expect(toCamelLspSettings(mainCatalog, null, undefined).camel).to.not.have.property('local-kamelet-directories');
			expect(toCamelLspSettings(mainCatalog, null, []).camel).to.not.have.property('local-kamelet-directories');
		});

		test('sends the local Kamelet directories of each workspace folder when a folder has other directories', () => {
			const directoriesByFolder = { 'file:///workspace/service': ['/workspace/service/kamelets'], 'file:///workspace/routes': [] };

			expect(toCamelLspSettings(undefined, null, ['./kamelets'], directoriesByFolder)).to.deep.equal({
				camel: { 'local-kamelet-directories': ['./kamelets'], 'workspace-folder-local-kamelet-directories': directoriesByFolder },
			});
		});

		// a file of /workspace/app would read the directories of /workspace if /workspace/app were left out
		test('sends the local Kamelet directories of every workspace folder, also of the ones with the directories of the files outside them', () => {
			const directoriesByFolder = { 'file:///workspace/app': ['/workspace/app/kamelets'], 'file:///workspace': ['/workspace/kamelets'] };

			expect(
				toCamelLspSettings(undefined, null, ['/workspace/app/kamelets'], directoriesByFolder).camel['workspace-folder-local-kamelet-directories'],
			).to.deep.equal(directoriesByFolder);
		});

		// the server builds its catalog again on every change of its settings, and the keys change with the workspace folders
		test('sends no local Kamelet directories of the workspace folders when every folder has the ones of the files outside them', () => {
			const sameDirectories = { 'file:///workspace/service': ['./kamelets'], 'file:///workspace/routes': ['./kamelets'] };

			expect(toCamelLspSettings(mainCatalog, null, [], undefined).camel).to.not.have.property('workspace-folder-local-kamelet-directories');
			expect(toCamelLspSettings(mainCatalog, null, [], {}).camel).to.not.have.property('workspace-folder-local-kamelet-directories');
			expect(toCamelLspSettings(mainCatalog, null, [], { 'file:///workspace/service': [] }).camel).to.not.have.property(
				'workspace-folder-local-kamelet-directories',
			);
			expect(toCamelLspSettings(mainCatalog, null, ['./kamelets'], sameDirectories).camel).to.not.have.property(
				'workspace-folder-local-kamelet-directories',
			);
		});
	});

	suite('toLocalKameletDirectories', () => {
		const HOME = os.homedir();
		const folder = { uri: vscode.Uri.file('/workspace/routes'), name: 'routes' };

		test('keeps the relative directories, which the server resolves against the folder of the edited file', () => {
			expect(toLocalKameletDirectories(['./kamelets', 'kamelets', '../shared/kamelets'], folder)).to.deep.equal([
				'./kamelets',
				'kamelets',
				'../shared/kamelets',
			]);
		});

		test('keeps the absolute directories', () => {
			const absolute = path.join(HOME, 'kamelets');

			expect(toLocalKameletDirectories([absolute], folder)).to.deep.equal([absolute]);
		});

		test('expands the home directory', () => {
			expect(toLocalKameletDirectories(['~', '~/kamelets', '${homeDir}/shared'], folder)).to.deep.equal([
				path.normalize(HOME),
				path.join(HOME, 'kamelets'),
				path.join(HOME, 'shared'),
			]);
		});

		test('turns ${cwd}, the folder of the edited file, into a relative directory', () => {
			expect(toLocalKameletDirectories(['${cwd}', '${cwd}/kamelets'], folder)).to.deep.equal(['.', './kamelets']);
		});

		test('expands ${workspaceFolder} and ${workspaceFolderBasename} to the given workspace folder', () => {
			expect(toLocalKameletDirectories(['${workspaceFolder}/kamelets', '../${workspaceFolderBasename}-kamelets'], folder)).to.deep.equal([
				path.join(folder.uri.fsPath, 'kamelets'),
				'../routes-kamelets',
			]);
		});

		test('keeps the workspace folder variables without a workspace folder, as the canvas does', () => {
			expect(toLocalKameletDirectories(['${workspaceFolder}/kamelets', './kamelets'], undefined)).to.deep.equal([
				'${workspaceFolder}/kamelets',
				'./kamelets',
			]);
		});

		test('turns an empty entry, which the canvas reads as the folder of the edited file, into a relative directory', () => {
			expect(toLocalKameletDirectories([''], folder)).to.deep.equal(['.']);
		});

		test('ignores the duplicates and the entries that are not directories', () => {
			expect(toLocalKameletDirectories(['./kamelets', '  ', 42, null, './kamelets'], folder)).to.deep.equal(['./kamelets']);
			expect(toLocalKameletDirectories(undefined, folder)).to.deep.equal([]);
			expect(toLocalKameletDirectories('./kamelets', folder)).to.deep.equal([]);
		});
	});

	suite('toWorkspaceFolderLocalKameletDirectories', () => {
		const folders = [
			{ uri: vscode.Uri.file('/workspace/service'), name: 'service' },
			{ uri: vscode.Uri.file('/workspace/routes'), name: 'routes' },
		];

		test('maps the URI of each workspace folder to the directories expanded for it', () => {
			expect(toWorkspaceFolderLocalKameletDirectories(['${workspaceFolder}/kamelets', '../${workspaceFolderBasename}-kamelets'], folders)).to.deep.equal({
				[folders[0].uri.toString()]: [path.join(folders[0].uri.fsPath, 'kamelets'), '../service-kamelets'],
				[folders[1].uri.toString()]: [path.join(folders[1].uri.fsPath, 'kamelets'), '../routes-kamelets'],
			});
		});

		test('maps each workspace folder to no directory when there are none', () => {
			expect(toWorkspaceFolderLocalKameletDirectories([], folders)).to.deep.equal({
				[folders[0].uri.toString()]: [],
				[folders[1].uri.toString()]: [],
			});
		});

		test('maps nothing in a window without a folder', () => {
			expect(toWorkspaceFolderLocalKameletDirectories(['./kamelets'], [])).to.deep.equal({});
		});
	});

	suite('readCamelLspSettings', () => {
		const originalGetConfiguration = vscode.workspace.getConfiguration;
		const originalShowWarningMessage = vscode.window.showWarningMessage;
		const originalIsMavenProject = KaotoCatalogService.isMavenProject;
		const originalWorkspaceFolders = Object.getOwnPropertyDescriptor(vscode.workspace, 'workspaceFolders')!;
		let mavenFolders: string[];

		/** @returns the workspace folders of the given paths under /workspace, `.` for /workspace itself, which it sets */
		const useWorkspaceFolders = (...folderPaths: string[]) => {
			const folders = folderPaths.map((folderPath) => {
				const absolutePath = path.posix.join('/workspace', folderPath);
				return { uri: vscode.Uri.file(absolutePath), name: path.posix.basename(absolutePath) };
			});
			Object.defineProperty(vscode.workspace, 'workspaceFolders', { get: () => folders, configurable: true });
			return folders;
		};

		/** Sets the given settings, by their full identifier, in place of the ones of the test host. */
		const useSettings = (settings: Record<string, unknown>) =>
			Object.defineProperty(vscode.workspace, 'getConfiguration', {
				value: (section?: string, scope?: vscode.ConfigurationScope | null) => {
					const config = originalGetConfiguration(section, scope);
					return {
						...config,
						get: (key: string, defaultValue?: unknown) => {
							const id = section ? `${section}.${key}` : key;
							return Object.hasOwn(settings, id) ? settings[id] : config.get(key, defaultValue);
						},
					};
				},
				configurable: true,
			});

		setup(() => {
			mavenFolders = [];
			KaotoCatalogService.isMavenProject = (uri: vscode.Uri) => Promise.resolve(mavenFolders.includes(uri.path));
		});

		teardown(() => {
			Object.defineProperty(vscode.workspace, 'getConfiguration', { value: originalGetConfiguration, configurable: true });
			Object.defineProperty(vscode.window, 'showWarningMessage', { value: originalShowWarningMessage, configurable: true });
			Object.defineProperty(vscode.workspace, 'workspaceFolders', originalWorkspaceFolders);
			KaotoCatalogService.isMavenProject = originalIsMavenProject;
		});

		test('reads the default catalog for an invalid catalog name without a warning, which the editor shows', async () => {
			useSettings({ 'kaoto.runtimeCatalogName': 'Camel Main 0.0.0' });
			const restoreCatalogServiceInstance = preserveKaotoCatalogServiceInstance();

			const settings = await initializeKaotoCatalogService().then(readCamelLspSettings).finally(restoreCatalogServiceInstance);

			expect(settings.camel['Camel catalog runtime provider']).to.equal('DEFAULT');
		});

		test('reads the default catalog in a Maven project, as the canvas does', async () => {
			useWorkspaceFolders('service');
			mavenFolders = ['/workspace/service'];
			const catalogService = {
				resolveSelectedIntegrationCatalog: () => quarkusCatalog,
				getDefaultIntegrationCatalog: () => mainCatalog,
			} as unknown as KaotoCatalogService;

			expect(await readCamelLspSettings(catalogService)).to.deep.equal({
				camel: {
					'Camel catalog version': '4.23.0',
					'Camel catalog runtime provider': 'DEFAULT',
					'local-kamelet-directories': DEFAULT_LOCAL_KAMELET_DIRECTORIES,
				},
			});
		});

		test('reads the selected catalog in a window without a folder', async () => {
			useWorkspaceFolders();
			const catalogService = {
				resolveSelectedIntegrationCatalog: () => quarkusCatalog,
				getDefaultIntegrationCatalog: () => mainCatalog,
			} as unknown as KaotoCatalogService;

			expect((await readCamelLspSettings(catalogService)).camel['Camel catalog runtime provider']).to.equal('QUARKUS');
		});

		test('reads the selected catalog when workspaceFolders is undefined', async () => {
			Object.defineProperty(vscode.workspace, 'workspaceFolders', { get: () => undefined, configurable: true });
			const catalogService = {
				resolveSelectedIntegrationCatalog: () => quarkusCatalog,
				getDefaultIntegrationCatalog: () => mainCatalog,
			} as unknown as KaotoCatalogService;

			expect((await readCamelLspSettings(catalogService)).camel['Camel catalog runtime provider']).to.equal('QUARKUS');
		});

		test('reads the selected catalog when not every folder of the window is a Maven project', async () => {
			useWorkspaceFolders('service', 'routes');
			mavenFolders = ['/workspace/service'];
			const catalogService = {
				resolveSelectedIntegrationCatalog: () => quarkusCatalog,
				getDefaultIntegrationCatalog: () => mainCatalog,
			} as unknown as KaotoCatalogService;

			expect(await readCamelLspSettings(catalogService)).to.deep.equal({
				camel: {
					'Camel catalog version': '4.22.1',
					'Camel catalog runtime provider': 'QUARKUS',
					'Camel catalog runtime provider version': '3.40.0',
					'local-kamelet-directories': DEFAULT_LOCAL_KAMELET_DIRECTORIES,
				},
			});
		});

		test('reads the selected integration catalog and kaoto.lsp.extraComponents', async () => {
			useSettings({ [KAOTO_LSP_EXTRA_COMPONENTS_SETTING_ID]: EXTRA_COMPONENTS });
			const catalogService = { resolveSelectedIntegrationCatalog: () => quarkusCatalog } as unknown as KaotoCatalogService;

			expect(await readCamelLspSettings(catalogService)).to.deep.equal(
				toCamelLspSettings(quarkusCatalog, EXTRA_COMPONENTS, DEFAULT_LOCAL_KAMELET_DIRECTORIES),
			);
		});

		test('reads kaoto.localKameletDirectories for each workspace folder, and for the files outside them as the first folder', async () => {
			const [service, routes] = useWorkspaceFolders('service', 'routes');
			useSettings({ [KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID]: ['${workspaceFolder}/kamelets', './kamelets'] });
			const catalogService = { resolveSelectedIntegrationCatalog: () => quarkusCatalog } as unknown as KaotoCatalogService;

			const settings = await readCamelLspSettings(catalogService);

			expect(settings.camel['local-kamelet-directories']).to.deep.equal([path.join(service.uri.fsPath, 'kamelets'), './kamelets']);
			expect(settings.camel['workspace-folder-local-kamelet-directories']).to.deep.equal({
				[service.uri.toString()]: [path.join(service.uri.fsPath, 'kamelets'), './kamelets'],
				[routes.uri.toString()]: [path.join(routes.uri.fsPath, 'kamelets'), './kamelets'],
			});
		});

		// the server builds its catalog again on every change of its settings
		test('reads the same settings for any workspace folders when kaoto.localKameletDirectories names no workspace folder', async () => {
			useSettings({ [KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID]: ['./kamelets', '${cwd}/shared', '~/kamelets'] });
			const catalogService = { resolveSelectedIntegrationCatalog: () => quarkusCatalog } as unknown as KaotoCatalogService;
			useWorkspaceFolders('service');
			const settings = await readCamelLspSettings(catalogService);

			for (const folders of [
				['service', 'routes'],
				['routes', 'service'],
				['.', 'service'],
			]) {
				useWorkspaceFolders(...folders);

				expect(await readCamelLspSettings(catalogService)).to.deep.equal(settings);
			}
			expect(settings.camel).to.not.have.property('workspace-folder-local-kamelet-directories');
		});

		suite('compared with the canvas', () => {
			const catalogService = { resolveSelectedIntegrationCatalog: () => undefined } as unknown as KaotoCatalogService;
			/** The forms of kaoto.localKameletDirectories that the canvas resolves with resolvePaths. */
			const DIRECTORIES = [
				'',
				'./kamelets',
				'kamelets',
				'../shared/kamelets',
				'~',
				'~/kamelets',
				'${homeDir}/kamelets',
				'${cwd}',
				'${cwd}/kamelets',
				'${workspaceFolder}/kamelets',
				'../${workspaceFolderBasename}-kamelets',
				path.join(path.sep, 'opt', 'kamelets'),
			];

			// On Windows a path without a drive, as /workspace is, is not absolute for the canvas and the server alike:
			// the canvas gives it the current drive and the server leaves it without one. These tests use a root with a drive.
			const realRoot = path.resolve(path.sep, 'workspace');

			/** @returns the workspace folders of the given paths under the real root, `.` for the root itself, which it sets */
			const useRealFolders = (...folderPaths: string[]) => {
				const folders = folderPaths.map((folderPath) => {
					const absolutePath = path.join(realRoot, folderPath);
					return { uri: vscode.Uri.file(absolutePath), name: path.basename(absolutePath) };
				});
				Object.defineProperty(vscode.workspace, 'workspaceFolders', { get: () => folders, configurable: true });
				return folders;
			};

			/**
			 * @returns the directories that the server reads for the given file, by the rule of LocalKamelets of Camel Language
			 * Server 1.38.0: the ones of the workspace folder that contains the file and has the most names, compared by whole names
			 * as java.nio.file.Path.startsWith compares them, a folder without a file URI being dropped, or else
			 * local-kamelet-directories; with a relative directory resolved against the folder of the file, and the first of the
			 * same directories kept
			 */
			const readByServer = (settings: CamelLspSettings, file: string) => {
				const namesOf = (location: string) =>
					path
						.normalize(location)
						.split(path.sep)
						.filter((name) => name !== '');
				// a path of java.nio ignores the case of its names on Windows only
				const isSameName = (name: string, other: string) =>
					process.platform === 'win32' ? name.toLowerCase() === other.toLowerCase() : name === other;
				const fileNames = namesOf(file);
				let innermost: { names: string[]; directories: string[] } | undefined;
				for (const [folderUri, folderDirectories] of Object.entries(settings.camel['workspace-folder-local-kamelet-directories'] ?? {})) {
					if (!folderUri.startsWith('file:')) {
						continue;
					}
					const names = namesOf(vscode.Uri.parse(folderUri).fsPath);
					const contains = names.length <= fileNames.length && names.every((name, index) => isSameName(name, fileNames[index]));
					if (contains && names.length > (innermost?.names.length ?? -1)) {
						innermost = { names, directories: folderDirectories };
					}
				}
				const directories = innermost?.directories ?? settings.camel['local-kamelet-directories'] ?? [];
				const fileFolder = path.dirname(file);
				return [
					...new Set(directories.map((directory) => path.normalize(path.isAbsolute(directory) ? directory : path.resolve(fileFolder, directory)))),
				];
			};

			/** @returns the directories that the canvas and the server read for a file of the given folder */
			const readByCanvasAndServer = async (fileFolder: string) => {
				const file = path.join(fileFolder, 'route.camel.yaml');
				return {
					canvas: resolvePathsForFile(DIRECTORIES, vscode.Uri.file(file)).map((directory) => directory.fsPath),
					// Uri.fsPath is how the canvas spells a path, with the drive letter in lower case on Windows
					server: readByServer(await readCamelLspSettings(catalogService), file).map((directory) => vscode.Uri.file(directory).fsPath),
				};
			};

			setup(() => {
				useSettings({ [KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID]: DIRECTORIES });
			});

			test('gives the server the directories of the canvas in a window with one folder', async () => {
				const [service] = useRealFolders('service');

				const { canvas, server } = await readByCanvasAndServer(path.join(service.uri.fsPath, 'src', 'main', 'resources', 'camel'));

				expect(server).to.deep.equal(canvas);
			});

			test('gives the server the directories of the canvas in a window without a folder', async () => {
				Object.defineProperty(vscode.workspace, 'workspaceFolders', { get: () => undefined, configurable: true });

				const { canvas, server } = await readByCanvasAndServer(path.resolve(path.sep, 'tmp', 'camel'));

				expect(server).to.deep.equal(canvas);
			});

			test('gives the server the directories of the canvas for a file of each folder of a window with several folders', async () => {
				for (const folder of useRealFolders('service', 'routes')) {
					const { canvas, server } = await readByCanvasAndServer(path.join(folder.uri.fsPath, 'camel'));

					expect(server).to.deep.equal(canvas);
					expect(server).to.include(path.join(folder.uri.fsPath, 'kamelets'));
				}
			});

			test('gives the server the directories of the canvas, the ones of the first folder, for a file outside the folders', async () => {
				const [service] = useRealFolders('service', 'routes');

				const { canvas, server } = await readByCanvasAndServer(path.resolve(path.sep, 'tmp', 'camel'));

				expect(server).to.deep.equal(canvas);
				expect(server).to.include(path.join(service.uri.fsPath, 'kamelets'));
			});

			test('gives the server the directories of the canvas, the ones of the innermost folder, with nested folders', async () => {
				const root = vscode.Uri.file(realRoot).fsPath;
				const app = vscode.Uri.file(path.join(realRoot, 'app')).fsPath;
				for (const folders of [
					['.', 'app'],
					['app', '.'],
				]) {
					useRealFolders(...folders);

					const inApp = await readByCanvasAndServer(path.join(app, 'src'));
					// apple starts like app: a comparison of the start of the paths would read the directories of app
					const inApple = await readByCanvasAndServer(path.join(root, 'apple'));

					expect(inApp.server).to.deep.equal(inApp.canvas);
					expect(inApp.server).to.include(path.join(app, 'kamelets'));
					expect(inApple.server).to.deep.equal(inApple.canvas);
					expect(inApple.server).to.include(path.join(root, 'kamelets'));
				}
			});

			test('gives the server the directories of the canvas with a folder whose path starts like another one', async () => {
				const [, appRoutes] = useRealFolders('app', 'app-routes');

				const { canvas, server } = await readByCanvasAndServer(path.join(appRoutes.uri.fsPath, 'camel'));

				expect(server).to.deep.equal(canvas);
				expect(server).to.include(path.join(appRoutes.uri.fsPath, 'kamelets'));
			});

			// the server compares the names of the paths as they are, except on Windows
			test('gives the server the directories of the canvas with a folder whose path differs from the one of the file in case only', async () => {
				useRealFolders('.', 'App');

				const { canvas, server } = await readByCanvasAndServer(path.join(vscode.Uri.file(path.join(realRoot, 'app')).fsPath, 'src'));

				expect(server).to.deep.equal(canvas);
			});
		});
	});
});
