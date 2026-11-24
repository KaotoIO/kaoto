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
import * as path from 'path'; // NOSONAR
import * as vscode from 'vscode';
import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';
import { KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID, KAOTO_LSP_EXTRA_COMPONENTS_SETTING_ID } from '../constants';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { KaotoCatalogService } from '../services/KaotoCatalogService';
import { expandPath } from '../utils/Path';

/** The runtime provider of the catalog of the Camel Language Server. */
export type CamelLspRuntimeProvider = 'DEFAULT' | 'QUARKUS' | 'SPRINGBOOT';

/**
 * The settings of the Camel Language Server, sent in its initializationOptions and in workspace/didChangeConfiguration.
 * Without a catalog version, the server uses the catalog it bundles.
 */
export interface CamelLspSettings {
	camel: {
		'Camel catalog version'?: string;
		'Camel catalog runtime provider'?: CamelLspRuntimeProvider;
		/** The Camel Quarkus or Camel Spring Boot version, whose catalog the server downloads. */
		'Camel catalog runtime provider version'?: string;
		'extra-components'?: unknown[];
		/**
		 * The directories of the local Kamelets, expanded for the first workspace folder as the canvas does for a file outside the
		 * folders: the server resolves a relative directory against the folder of the edited file.
		 * The 1.38.0 server reads them for every file when `workspace-folder-local-kamelet-directories` is not sent, and else for
		 * the files that it cannot place in one of the workspace folders: the files outside them, and the files whose URI it cannot
		 * turn into a path, such as the ones of a Windows share whose host `java.net.URI` does not take (`\\wsl$\…`, a host name
		 * with `_`), for which it keeps only the absolute directories. A 1.37.x server, which `kaoto.lsp.serverJarPath` can run,
		 * reads them for every file.
		 */
		'local-kamelet-directories'?: string[];
		/**
		 * The directories of the local Kamelets of the files of each workspace folder, by the URI of the folder: the 1.38.0 server
		 * reads the ones of the innermost folder that contains the edited file. Sent only when a folder has other directories than
		 * `local-kamelet-directories`, see `toCamelLspSettings`. A 1.37.x server ignores them, and a server before 1.37.0 reads
		 * neither these nor `local-kamelet-directories`.
		 */
		'workspace-folder-local-kamelet-directories'?: Record<string, string[]>;
	};
}

/**
 * @returns the settings of the server for the integration catalog of the canvas, the one selected in Kaoto or the default one
 * in a Maven project, `kaoto.lsp.extraComponents` and `kaoto.localKameletDirectories`
 */
export async function readCamelLspSettings(catalogService: KaotoCatalogService): Promise<CamelLspSettings> {
	// the canvas of a Maven project uses the default catalog, not the selected one
	const catalog = (await isMavenWindow()) ? catalogService.getDefaultIntegrationCatalog() : catalogService.resolveSelectedIntegrationCatalog();
	const configuration = vscode.workspace.getConfiguration();
	const extraComponents = configuration.get<unknown[] | null>(KAOTO_LSP_EXTRA_COMPONENTS_SETTING_ID);
	const localKameletDirectories = configuration.get<unknown>(KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID);
	const workspaceFolders = vscode.workspace.workspaceFolders ?? [];
	return toCamelLspSettings(
		catalog,
		extraComponents,
		// the canvas takes the first workspace folder for a file outside the folders
		toLocalKameletDirectories(localKameletDirectories, workspaceFolders[0]),
		toWorkspaceFolderLocalKameletDirectories(localKameletDirectories, workspaceFolders),
	);
}

/**
 * @returns whether every folder of the window is a Maven project, since one server serves the window
 */
async function isMavenWindow(): Promise<boolean> {
	const folders = vscode.workspace.workspaceFolders ?? [];
	const mavenFolders = await Promise.all(folders.map((folder) => KaotoCatalogService.isMavenProject(folder.uri)));
	return folders.length > 0 && mavenFolders.every(Boolean);
}

/**
 * Maps a Kaoto catalog to the settings of the server: the Camel version of the catalog, which is not the version of a
 * Camel Quarkus catalog, its runtime provider, and the Camel Quarkus or Camel Spring Boot version.
 * The catalogs of the indexes before @kaoto/camel-catalog 0.4.8 lack these versions: the version of the catalog stands in for
 * the Camel Quarkus or Camel Spring Boot version, and for the Camel version except in a Camel Quarkus catalog.
 * Citrus catalogs are not Camel catalogs: nothing is set for them, and the server keeps the catalog it bundles.
 * The local Kamelet directories of each workspace folder go only when a folder has other directories than the files outside
 * the folders, as with `${workspaceFolder}` in a window with several folders: their keys change with the workspace folders, and
 * the server builds its catalog again on every change of its settings.
 */
export function toCamelLspSettings(
	catalog: CatalogLibraryEntry | undefined,
	extraComponents?: unknown[] | null,
	localKameletDirectories?: string[],
	workspaceFolderLocalKameletDirectories?: Record<string, string[]>,
): CamelLspSettings {
	const settings: CamelLspSettings = { camel: {} };
	if (catalog && !catalog.runtime.toLowerCase().includes('citrus')) {
		const runtimeProvider = toCamelLspRuntimeProvider(catalog.runtime);
		// without a Camel version, the server keeps its bundled Camel catalog
		const camelVersion = catalog.camelCatalogVersion || (runtimeProvider === 'QUARKUS' ? undefined : catalog.version);
		if (camelVersion) {
			settings.camel['Camel catalog version'] = camelVersion;
		}
		settings.camel['Camel catalog runtime provider'] = runtimeProvider;
		if (runtimeProvider !== 'DEFAULT') {
			settings.camel['Camel catalog runtime provider version'] = catalog.runtimeProviderVersion || catalog.version;
		}
	}
	const components = toExtraComponents(extraComponents);
	if (components.length > 0) {
		settings.camel['extra-components'] = components;
	}
	const directories = localKameletDirectories ?? [];
	if (directories.length > 0) {
		settings.camel['local-kamelet-directories'] = directories;
	}
	// the whole map, also the folders with the directories of the files outside them: the files of a folder left out would read
	// the directories of a folder around it
	const directoriesByFolder = workspaceFolderLocalKameletDirectories ?? {};
	if (Object.values(directoriesByFolder).some((folderDirectories) => !haveSameDirectories(folderDirectories, directories))) {
		settings.camel['workspace-folder-local-kamelet-directories'] = directoriesByFolder;
	}
	return settings;
}

/**
 * @returns whether the lists have the same directories in the same order, the order in which the server reads them
 */
function haveSameDirectories(directories: string[], others: string[]): boolean {
	return directories.length === others.length && directories.every((directory, index) => directory === others[index]);
}

/**
 * Maps `kaoto.localKameletDirectories` to the directories of the server for the files of a workspace folder, with
 * `expandPath`, the expansion of the canvas. The canvas resolves the directories against the folder of the edited file, and
 * the server resolves a relative directory against it too: so a relative directory stays relative, and `${cwd}`, the folder
 * of the file, becomes `.`, as does an empty entry, which the canvas reads as that folder. `${workspaceFolder}` and
 * `${workspaceFolderBasename}` give the directories of the given folder, and stay as they are without one, as on the canvas.
 *
 * @returns the directories, without duplicates
 */
export function toLocalKameletDirectories(directories: unknown, workspaceFolder: Pick<vscode.WorkspaceFolder, 'uri' | 'name'> | undefined): string[] {
	if (!Array.isArray(directories)) {
		return [];
	}
	const resolved = new Set<string>();
	for (const directory of directories) {
		if (typeof directory !== 'string') {
			continue;
		}
		// the server drops a blank directory, and reads the folder of the edited file for '.'
		const entry = directory === '' ? '.' : directory;
		if (entry.trim() === '') {
			continue;
		}
		const expanded = expandPath(entry, '.', workspaceFolder);
		resolved.add(path.isAbsolute(expanded) ? path.normalize(expanded) : expanded);
	}
	return [...resolved];
}

/**
 * Maps `kaoto.localKameletDirectories` to the directories of the files of each workspace folder, by the URI of the folder as
 * VS Code gives it. The canvas takes the innermost workspace folder that contains the edited file for `${workspaceFolder}`
 * and `${workspaceFolderBasename}`, and the server reads the directories of that folder too.
 *
 * @returns the directories of each workspace folder, see `toLocalKameletDirectories`
 */
export function toWorkspaceFolderLocalKameletDirectories(
	directories: unknown,
	workspaceFolders: readonly Pick<vscode.WorkspaceFolder, 'uri' | 'name'>[],
): Record<string, string[]> {
	return Object.fromEntries(workspaceFolders.map((folder) => [folder.uri.toString(), toLocalKameletDirectories(directories, folder)]));
}

/**
 * @returns the entries of `kaoto.lsp.extraComponents` that describe a component with a scheme: the server fails its whole
 * catalog on any other entry
 */
function toExtraComponents(entries: unknown[] | null | undefined): unknown[] {
	if (!Array.isArray(entries)) {
		return [];
	}
	const components = entries.filter((entry) => typeof (entry as { component?: { scheme?: unknown } } | null)?.component?.scheme === 'string');
	if (components.length < entries.length) {
		KaotoOutputChannel.logWarning(
			`Ignored ${entries.length - components.length} entries of ${KAOTO_LSP_EXTRA_COMPONENTS_SETTING_ID} that describe no component with a scheme`,
		);
	}
	return components;
}

/**
 * Maps the runtime of a Kaoto catalog, Main, Quarkus or Spring Boot, to the runtime provider of the server.
 */
export function toCamelLspRuntimeProvider(runtime: string): CamelLspRuntimeProvider {
	const normalized = runtime.toLowerCase();
	if (normalized.includes('quarkus')) {
		return 'QUARKUS';
	}
	if (normalized.includes('spring')) {
		return 'SPRINGBOOT';
	}
	return 'DEFAULT';
}
