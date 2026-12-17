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
import { assert } from 'chai';
import childProcess from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CamelExecutorFactory } from '../../executors/CamelExecutorFactory';
import { CamelLauncherExecutor } from '../../executors/CamelLauncherExecutor';
import { JBangService } from '../../services/JBangService';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { MavenRuntimeDetector } from '../../services/MavenRuntimeDetector';
import { preserveKaotoCatalogServiceInstance } from '../utils/TestSetup';

suite('MavenRuntimeDetector', () => {
	const restores: (() => void)[] = [];
	const expectedRuntimeInfo = { runtime: 'camel-main', camelVersion: '4.18.5' };
	let projectFolder: string;
	let integrationFilePath: string;
	let configuredVersion: string;
	let executedCommands: string[];
	let jbangCwds: (string | undefined)[];
	let executedFiles: { file: string; args: string[]; cwd: string | undefined }[];

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	function stubJBangExecutor(): void {
		stub(CamelExecutorFactory, 'createExecutor', async () => ({
			getConfig: () => ({ type: 'jbang', version: '4.18.5' }),
		}));
	}

	setup(() => {
		projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-maven-project-'));
		fs.writeFileSync(path.join(projectFolder, 'pom.xml'), '<project/>');
		integrationFilePath = path.join(projectFolder, 'route.camel.yaml');
		configuredVersion = '4.18.5';
		executedCommands = [];
		jbangCwds = [];
		executedFiles = [];

		restores.push(preserveKaotoCatalogServiceInstance());
		(KaotoCatalogService as unknown as { instance: unknown }).instance = {
			getSelectedIntegrationCatalog: async () => undefined,
			getCamelVersionForCLI: () => configuredVersion,
		};
		stub(JBangService, 'exec', async (args: string, options?: { cwd?: string }) => {
			executedCommands.push(`jbang ${args}`);
			jbangCwds.push(options?.cwd);
			return { stdout: JSON.stringify(expectedRuntimeInfo), stderr: '' };
		});
		stub(childProcess, 'execFileSync', (file: string, args: string[], options: { cwd?: string }) => {
			executedFiles.push({ file, args, cwd: options.cwd });
			return Buffer.from(JSON.stringify(expectedRuntimeInfo));
		});
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
		fs.rmSync(projectFolder, { recursive: true, force: true });
	});

	test('Should run the Camel Launcher on the Java of its executor, without a shell', async () => {
		// a shell would expand the $ of this path
		const javaExecutable = '/opt/jdk $21/bin/java';
		const executor = new CamelLauncherExecutor({ type: 'camel-launcher', version: '4.18.5' }, '/launchers/camel-launcher.jar', javaExecutable);
		stub(CamelExecutorFactory, 'createExecutor', async () => executor);

		const runtimeInfo = await MavenRuntimeDetector.getRuntimeInfoFromMavenContext(integrationFilePath);

		assert.isEmpty(executedCommands);
		assert.deepEqual(executedFiles, [
			{ file: javaExecutable, args: ['-jar', '/launchers/camel-launcher.jar', 'dependency', 'runtime', '--json', 'pom.xml'], cwd: projectFolder },
		]);
		assert.deepEqual(runtimeInfo, expectedRuntimeInfo as unknown as typeof runtimeInfo);
	});

	for (const version of ['4.14.0', '4.14.2.redhat-00006']) {
		test(`Should keep the Camel version when it is at least 4.13 (${version})`, async () => {
			configuredVersion = version;
			stubJBangExecutor();

			const runtimeInfo = await MavenRuntimeDetector.getRuntimeInfoFromMavenContext(integrationFilePath);

			assert.isEmpty(executedFiles);
			assert.deepEqual(executedCommands, [`jbang "-Dcamel.jbang.version=${version}" camel@apache/camel dependency runtime --json pom.xml`]);
			assert.deepEqual(jbangCwds, [projectFolder]);
			assert.deepEqual(runtimeInfo, expectedRuntimeInfo as unknown as typeof runtimeInfo);
		});
	}

	for (const version of ['4.10.7', '4.10.7.redhat-00009']) {
		test(`Should fall back to 4.13.0 when the Camel version is older than 4.13 (${version})`, async () => {
			configuredVersion = version;
			stubJBangExecutor();

			const runtimeInfo = await MavenRuntimeDetector.getRuntimeInfoFromMavenContext(integrationFilePath);

			assert.isEmpty(executedFiles);
			assert.deepEqual(executedCommands, ['jbang "-Dcamel.jbang.version=4.13.0" camel@apache/camel dependency runtime --json pom.xml']);
			assert.deepEqual(runtimeInfo, expectedRuntimeInfo as unknown as typeof runtimeInfo);
		});
	}

	for (const unreadableVersion of ['next', '4.10.7.redhat-00009-0001']) {
		test(`Should fall back to 4.13.0 when the Camel version cannot be read (${unreadableVersion})`, async () => {
			configuredVersion = unreadableVersion;
			stubJBangExecutor();

			const runtimeInfo = await MavenRuntimeDetector.getRuntimeInfoFromMavenContext(integrationFilePath);

			assert.isEmpty(executedFiles);
			assert.deepEqual(executedCommands, ['jbang "-Dcamel.jbang.version=4.13.0" camel@apache/camel dependency runtime --json pom.xml']);
			assert.deepEqual(runtimeInfo, expectedRuntimeInfo as unknown as typeof runtimeInfo);
		});
	}
});
