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
import { CamelCommandAPI } from '../../executors/api/CamelCommandAPI';
import { CamelExecutorFactory } from '../../executors/CamelExecutorFactory';
import { JBangService } from '../../services/JBangService';

suite('CamelCommandAPI - capture', () => {
	const restores: (() => void)[] = [];

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	function stubExecution(command: string, args: string[]): void {
		stub(CamelExecutorFactory, 'createExecutor', async () => ({
			execute: async () => ({ execution: { command, args } }),
		}));
	}

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	test('Should capture infra list of the jbang executor through the JBang service', async () => {
		const runs: { args: string[]; options?: { cwd?: string } }[] = [];
		stubExecution('jbang', ['camel@apache/camel', 'infra', 'list', '--json']);
		stub(JBangService, 'execFile', async (args: string[], options?: { cwd?: string }) => {
			runs.push({ args, options });
			return { stdout: '[]', stderr: '' };
		});

		const output = await CamelCommandAPI.captureInfraList('/work');

		assert.equal(output, '[]');
		assert.deepEqual(runs, [{ args: ['camel@apache/camel', 'infra', 'list', '--json'], options: { cwd: '/work' } }]);
	});

	test('Should run the java of the Camel Launcher without the JBang service', async () => {
		stubExecution(process.execPath, ['-e', 'process.stdout.write("[]")']);
		stub(JBangService, 'execFile', async () => {
			throw new Error('The Camel Launcher must not run through the JBang service');
		});

		const output = await CamelCommandAPI.captureInfraList();

		assert.equal(output, '[]');
	});
});
