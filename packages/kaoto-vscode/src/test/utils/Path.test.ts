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
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { expandPath, findExecutableOnPath, isInsideDirectory, resolvePaths, resolvePathsForFile } from '../../utils/Path';

suite('Path', () => {
	suite('expandPath', () => {
		const CWD = path.join(path.sep, 'some', 'cwd');
		const folder = { uri: vscode.Uri.file('/workspace/service'), name: 'service' };

		test('keeps a relative path relative', () => {
			expect(expandPath('./kamelets', CWD, folder)).to.equal('./kamelets');
			expect(expandPath('../${workspaceFolderBasename}-kamelets', CWD, folder)).to.equal('../service-kamelets');
		});

		test('expands the tilde and ${homeDir} to the home directory', () => {
			expect(expandPath('~', CWD, folder)).to.equal(os.homedir());
			expect(expandPath('~/kamelets', CWD, folder)).to.equal(path.join(os.homedir(), 'kamelets'));
			expect(expandPath('${homeDir}/kamelets', CWD, folder)).to.equal(`${os.homedir()}/kamelets`);
		});

		test('expands ${cwd} and the variables of the given workspace folder', () => {
			expect(expandPath('${cwd}/kamelets', CWD, folder)).to.equal(`${CWD}/kamelets`);
			expect(expandPath('${workspaceFolder}/kamelets', CWD, folder)).to.equal(`${folder.uri.fsPath}/kamelets`);
		});

		test('keeps the variables of a workspace folder without one', () => {
			expect(expandPath('${workspaceFolder}/kamelets', CWD, undefined)).to.equal('${workspaceFolder}/kamelets');
		});

		test('keeps the dollar signs of the paths and names that it puts in', () => {
			for (const name of ['a$$b', "it$'s", 'x$&y', 'v$`1']) {
				const dollarFolder = { uri: vscode.Uri.file(`/workspace/${name}`), name };
				const dollarCwd = path.join(path.sep, 'routes', name);

				expect(expandPath('${workspaceFolder}/kamelets', CWD, dollarFolder)).to.equal(`${dollarFolder.uri.fsPath}/kamelets`);
				expect(expandPath('../${workspaceFolderBasename}-kamelets', CWD, dollarFolder)).to.equal(`../${name}-kamelets`);
				expect(expandPath('${cwd}/kamelets', dollarCwd, folder)).to.equal(`${dollarCwd}/kamelets`);
			}
		});
	});

	suite('resolvePaths', () => {
		const originalWorkspaceFolders = Object.getOwnPropertyDescriptor(vscode.workspace, 'workspaceFolders')!;
		const app = { uri: vscode.Uri.file('/workspace/app'), name: 'app' };
		const appRoutes = { uri: vscode.Uri.file('/workspace/app-routes'), name: 'app-routes' };

		setup(() => {
			Object.defineProperty(vscode.workspace, 'workspaceFolders', { get: () => [app, appRoutes], configurable: true });
		});

		teardown(() => {
			Object.defineProperty(vscode.workspace, 'workspaceFolders', originalWorkspaceFolders);
		});

		test('takes the workspace folder that contains cwd, not an earlier one whose path starts like it', () => {
			const cwd = path.join(appRoutes.uri.fsPath, 'src');

			expect([...resolvePaths(['${workspaceFolder}/kamelets', '${homeDir}/${workspaceFolderBasename}'], cwd)]).to.deep.equal([
				path.join(appRoutes.uri.fsPath, 'kamelets'),
				path.join(os.homedir(), 'app-routes'),
			]);
		});

		test('takes the innermost workspace folder that contains cwd, in any order of the folders', () => {
			const root = { uri: vscode.Uri.file('/workspace'), name: 'workspace' };
			for (const folders of [
				[root, app, appRoutes],
				[app, appRoutes, root],
			]) {
				Object.defineProperty(vscode.workspace, 'workspaceFolders', { get: () => folders, configurable: true });

				expect([
					...resolvePaths(['${workspaceFolder}/kamelets', '${homeDir}/${workspaceFolderBasename}'], path.join(app.uri.fsPath, 'src')),
				]).to.deep.equal([path.join(app.uri.fsPath, 'kamelets'), path.join(os.homedir(), 'app')]);
				// apple starts like app: a comparison of the start of the paths would take app
				expect([...resolvePaths(['${workspaceFolder}/kamelets'], path.join(root.uri.fsPath, 'apple'))]).to.deep.equal([
					path.join(root.uri.fsPath, 'kamelets'),
				]);
			}
		});

		test('takes the first workspace folder when none contains cwd', () => {
			expect([...resolvePaths(['${workspaceFolder}/kamelets'], path.join(path.sep, 'tmp', 'camel'))]).to.deep.equal([
				path.join(app.uri.fsPath, 'kamelets'),
			]);
		});
	});

	suite('resolvePathsForFile', () => {
		test('resolves the paths against the folder of the file, as file URIs', () => {
			const routes = path.resolve(path.sep, 'workspace', 'routes');
			const opt = path.resolve(path.sep, 'opt', 'kamelets');

			expect(
				resolvePathsForFile(['./kamelets', '../shared', opt], vscode.Uri.file(path.join(routes, 'route.camel.yaml'))).map((uri) => uri.toString()),
			).to.deep.equal([
				vscode.Uri.file(path.join(routes, 'kamelets')).toString(),
				vscode.Uri.file(path.resolve(routes, '..', 'shared')).toString(),
				vscode.Uri.file(opt).toString(),
			]);
		});
	});

	suite('isInsideDirectory', () => {
		const DIRECTORY = path.join(path.sep, 'workspace', 'app');

		test('accepts the directory and the paths inside it', () => {
			expect(isInsideDirectory(DIRECTORY, DIRECTORY)).to.be.true;
			expect(isInsideDirectory(DIRECTORY, path.join(DIRECTORY, 'src', 'route.camel.yaml'))).to.be.true;
		});

		test('rejects the paths next to or above it, also when they start like it', () => {
			expect(isInsideDirectory(DIRECTORY, path.join(path.sep, 'workspace', 'app-routes'))).to.be.false;
			expect(isInsideDirectory(DIRECTORY, path.join(path.sep, 'workspace'))).to.be.false;
			expect(isInsideDirectory(DIRECTORY, path.join(DIRECTORY, '..', 'other'))).to.be.false;
		});
	});

	suite('findExecutableOnPath', () => {
		let dir: string;

		const emptyFolder = (): string => fs.mkdtempSync(path.join(dir, 'bin-'));

		/** @returns a new folder with a file of the name, executable by default */
		const folderWith = (name: string, mode = 0o755): string => {
			const folder = emptyFolder();
			fs.writeFileSync(path.join(folder, name), '#!/bin/sh\n', { mode });
			return folder;
		};

		setup(function () {
			if (process.platform === 'win32') {
				this.skip(); // the lookup goes by the execute permission, which Windows does not have
			}
			dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-path-'));
		});

		teardown(() => {
			if (dir) {
				fs.rmSync(dir, { recursive: true, force: true });
			}
		});

		test('finds the executable in the first folder of the PATH that has one', () => {
			const first = folderWith('java');
			const second = folderWith('java');

			expect(findExecutableOnPath('java', [emptyFolder(), first, second].join(path.delimiter))).to.equal(path.join(first, 'java'));
		});

		test('passes over a file that may not run', () => {
			const executable = folderWith('java');

			expect(findExecutableOnPath('java', [folderWith('java', 0o644), executable].join(path.delimiter))).to.equal(path.join(executable, 'java'));
		});

		test('passes over a folder of the name', () => {
			const folderWithFolder = emptyFolder();
			fs.mkdirSync(path.join(folderWithFolder, 'java'));
			const executable = folderWith('java');

			expect(findExecutableOnPath('java', [folderWithFolder, executable].join(path.delimiter))).to.equal(path.join(executable, 'java'));
		});

		test('finds none when no folder of the PATH has the executable', () => {
			expect(findExecutableOnPath('java', [emptyFolder(), path.join(dir, 'missing')].join(path.delimiter))).to.be.undefined;
		});

		test('finds none without a PATH', () => {
			expect(findExecutableOnPath('java', undefined)).to.be.undefined;
		});
	});
});
