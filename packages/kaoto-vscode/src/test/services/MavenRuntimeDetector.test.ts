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
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { MavenRuntimeDetector } from '../../services/MavenRuntimeDetector';
import { preserveKaotoCatalogServiceInstance } from '../utils/TestSetup';

suite('MavenRuntimeDetector', () => {
	const restores: (() => void)[] = [];
	let projectFolder: string;
	let executedCommands: string[];
	let executedFiles: { file: string; args: string[]; cwd: string | undefined }[];

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	setup(() => {
		projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-maven-project-'));
		fs.writeFileSync(path.join(projectFolder, 'pom.xml'), '<project/>');
		executedCommands = [];
		executedFiles = [];

		restores.push(preserveKaotoCatalogServiceInstance());
		(KaotoCatalogService as unknown as { instance: unknown }).instance = {
			getSelectedIntegrationCatalog: async () => undefined,
			getCamelVersionForCLI: () => '4.18.5',
		};
		stub(childProcess, 'execSync', (command: string) => {
			executedCommands.push(command);
			return Buffer.from('{"runtime":"camel-main","camelVersion":"4.18.5"}');
		});
		stub(childProcess, 'execFileSync', (file: string, args: string[], options: { cwd?: string }) => {
			executedFiles.push({ file, args, cwd: options.cwd });
			return Buffer.from('{"runtime":"camel-main","camelVersion":"4.18.5"}');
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

		const runtimeInfo = await MavenRuntimeDetector.getRuntimeInfoFromMavenContext(path.join(projectFolder, 'route.camel.yaml'));

		assert.isEmpty(executedCommands);
		assert.deepEqual(executedFiles, [
			{ file: javaExecutable, args: ['-jar', '/launchers/camel-launcher.jar', 'dependency', 'runtime', '--json', 'pom.xml'], cwd: projectFolder },
		]);
		assert.deepEqual(runtimeInfo, { runtime: 'camel-main', camelVersion: '4.18.5' } as unknown as typeof runtimeInfo);
	});
});
