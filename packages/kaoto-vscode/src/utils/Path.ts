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
import fs from 'fs'; // NOSONAR
import * as os from 'os'; // NOSONAR
import { Uri, workspace, WorkspaceFolder } from 'vscode';

/**
 * Compare two given paths to see if they are the same. Normalizes the string and takes case-sensitive OSes into account.
 *
 * @param path1 string representing the first path to be compared
 * @param path2 string representing the second path to be compared
 * @returns `true` if paths are equal `false` otherwise.
 */
export function arePathsEqual(path1: string, path2: string): boolean {
	const normalizedPath1 = path.normalize(path1);
	const normalizedPath2 = path.normalize(path2);

	// on Windows and macOS, perform case-insensitive comparison
	if (process.platform === 'win32' || process.platform === 'darwin') {
		return normalizedPath1.toLowerCase() === normalizedPath2.toLowerCase();
	}

	// on Linux (and other case-sensitive systems), compare as-is
	return normalizedPath1 === normalizedPath2;
}

/** Whether a path stays inside a directory, rather than pointing next to or above it. */
export function isInsideDirectory(directory: string, candidatePath: string): boolean {
	const relative = path.relative(directory, candidatePath);
	return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !relative.startsWith('../') && !path.isAbsolute(relative);
}

/**
 * Find the folder containing the pom.xml file for a given file.
 *
 * @param currentFile string representing the file to find the pom.xml folder for
 * @returns the folder containing the pom.xml file or undefined if not found
 */
export function findFolderOfPomXml(currentFile: string): string | undefined {
	const parentFolder = path.dirname(currentFile);
	if (parentFolder !== undefined && parentFolder !== currentFile) {
		if (fs.existsSync(path.join(parentFolder, 'pom.xml'))) {
			return parentFolder;
		} else {
			return findFolderOfPomXml(parentFolder);
		}
	}
	return undefined;
}

/**
 * Resolve a list of paths against the current working directory.
 *
 * @param paths The list of paths to resolve
 * @param cwd The current working directory
 * @returns The resolved paths
 */
export function resolvePaths(paths: string[], cwd: string): Set<string> {
	const allResolvedPaths = paths.map((p) => resolvePathAgainstCwd(p, cwd));
	return new Set(allResolvedPaths);
}

/**
 * Resolve a list of paths for a file: against the folder of the file, as the canvas resolves `kaoto.localKameletDirectories`
 * for the file it edits.
 *
 * @param paths The list of paths to resolve
 * @param file The file
 * @returns The resolved paths, as file URIs
 */
export function resolvePathsForFile(paths: string[], file: Uri): Uri[] {
	return [...resolvePaths(paths, path.dirname(file.fsPath))].map((resolved) => Uri.file(resolved));
}

/**
 * Helper to properly resolve path to be relative to cwd unless already absolute.
 *
 * @param pathString The path string to resolve
 * @param cwd The current working directory
 * @returns The resolved path
 */
// The cwd parameter changes based on which file/folder is clicked in the integrations view.
function resolvePathAgainstCwd(pathString: string, cwd: string): string {
	// Expand tilde and VS Code variables first
	const expandedPath = expandPath(pathString, cwd, findWorkspaceFolder(cwd));

	// resolve absolute paths first
	if (path.isAbsolute(expandedPath)) {
		return path.normalize(expandedPath);
	}

	// then resolve relative paths against cwd
	return path.normalize(path.resolve(cwd, expandedPath));
}

/**
 * Expands the tilde (~) and the VS Code variables of a path, without resolving it against cwd.
 *
 * @param pathString The path string that may start with a tilde and contain VS Code variables
 * @param cwd The current working directory (used for ${cwd} variable)
 * @param workspaceFolder The workspace folder of ${workspaceFolder} and ${workspaceFolderBasename}, which stay as they are without one
 * @returns The path string with the tilde and the variables expanded
 */
export function expandPath(pathString: string, cwd: string, workspaceFolder: Pick<WorkspaceFolder, 'uri' | 'name'> | undefined): string {
	// Expand tilde (~) to home directory
	let expandedTilde = pathString;
	if (pathString === '~') {
		expandedTilde = os.homedir();
	} else if (pathString.startsWith('~/') || pathString.startsWith('~\\')) {
		expandedTilde = path.join(os.homedir(), pathString.slice(2));
	}

	return expandVSCodeVariables(expandedTilde, cwd, workspaceFolder);
}

/**
 * @returns the innermost workspace folder that contains cwd, compared as the Camel Language Server compares paths
 * (case-sensitively on macOS, unlike vscode.workspace.getWorkspaceFolder), or else the first workspace folder
 */
function findWorkspaceFolder(cwd: string): WorkspaceFolder | undefined {
	const workspaceFolders = workspace.workspaceFolders;
	if (workspaceFolders && workspaceFolders.length > 0) {
		// the folders that contain cwd, and not the ones whose path only starts like it, are nested: the innermost has the longest path
		const containing = workspaceFolders.filter((wf) => isInsideDirectory(wf.uri.fsPath, cwd));
		return containing.sort((a, b) => b.uri.fsPath.length - a.uri.fsPath.length)[0] ?? workspaceFolders[0];
	}
	return undefined;
}

/**
 * Expands VS Code variables in a path string.
 * Supports common variables - ${workspaceFolder}, ${workspaceFolderBasename}, ${cwd}, ${homeDir} - in the path string.
 *
 * @param pathString The path string that may contain VS Code variables
 * @param cwd The current working directory (used for ${cwd} variable)
 * @param workspaceFolder The workspace folder (used for ${workspaceFolder} and ${workspaceFolderBasename} variables)
 * @returns The path string with variables expanded
 */
function expandVSCodeVariables(pathString: string, cwd: string, workspaceFolder: Pick<WorkspaceFolder, 'uri' | 'name'> | undefined): string {
	if (!pathString.includes('${')) {
		return pathString;
	}

	// the values are put in by functions: in a replacement string, $$, $&, $` and $' of a path or name are patterns
	let expanded = pathString;

	// Handle ${workspaceFolder}
	if (workspaceFolder) {
		expanded = expanded.replaceAll('${workspaceFolder}', () => workspaceFolder.uri.fsPath);
		expanded = expanded.replaceAll('${workspaceFolderBasename}', () => workspaceFolder.name);
	}

	// Handle ${cwd}
	expanded = expanded.replaceAll('${cwd}', () => cwd);

	// Handle ${homeDir}
	expanded = expanded.replaceAll('${homeDir}', () => os.homedir());

	return expanded;
}

/**
 * Finds an executable in the folders of a PATH, in their order, as Linux and macOS do for a process started without a
 * shell, such as with `execFile`.
 *
 * @param name the file name of the executable, without a folder
 * @param searchPath the PATH to look in; an empty or relative folder counts from the current folder
 * @returns the path of the first file of that name that may run, or undefined when there is none
 */
export function findExecutableOnPath(name: string, searchPath: string | undefined): string | undefined {
	return searchPath
		?.split(path.delimiter)
		.map((folder) => path.resolve(folder, name))
		.find(isExecutableFile);
}

function isExecutableFile(file: string): boolean {
	try {
		fs.accessSync(file, fs.constants.X_OK);
		return fs.statSync(file).isFile();
	} catch {
		return false;
	}
}
