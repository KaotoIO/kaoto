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
import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';
import { JBangService } from '../../services/JBangService';
import { runFileWithStatusBar, runJBangCommandWithStatusBar, verifyJBangExists } from '../../utils/Process';

suite('Process - runFileWithStatusBar', () => {
	test('Should pass an argument to the program as it is, without a shell expanding it', async () => {
		const launcherJarPath = 'C:\\Users\\R&D $HOME%USERNAME%`whoami`\\camel-launcher.jar';

		const output = await runFileWithStatusBar('node', ['-e', 'process.stdout.write(process.argv[1])', launcherJarPath], 'Testing...');

		assert.isTrue(output.success, output.stderr);
		assert.equal(output.stdout, launcherJarPath);
	});

	test('Should report a program that fails', async () => {
		const output = await runFileWithStatusBar('node', ['-e', 'process.exit(3)'], 'Testing...');

		assert.isFalse(output.success);
	});

	test('Should report a program that does not exist', async () => {
		const output = await runFileWithStatusBar('kaoto-program-that-does-not-exist', [], 'Testing...');

		assert.isFalse(output.success);
		assert.include(output.stderr, 'ENOENT');
	});
});

suite('Process - JBang', () => {
	const restores: (() => void)[] = [];

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	test('Should run the JBang command through the JBang service', async () => {
		const jbangArgs: string[] = [];
		stub(JBangService, 'exec', async (args: string) => {
			jbangArgs.push(args);
			return { stdout: '0.145.0', stderr: '' };
		});

		const output = await runJBangCommandWithStatusBar('trust list', 'Testing...');

		assert.deepEqual(jbangArgs, ['trust list']);
		assert.deepEqual(output, { stdout: '0.145.0', stderr: '', success: true });
	});

	test('Should report JBang as missing, and log why, when jbang version fails', async () => {
		const errors: string[] = [];
		stub(KaotoOutputChannel, 'logError', (message: string) => errors.push(message));
		stub(JBangService, 'exec', async () => {
			throw new Error('Command failed: jbang version\nThe process cannot access the file because it is being used by another process.');
		});

		const exists = await verifyJBangExists();

		assert.isFalse(exists);
		assert.lengthOf(errors, 1);
		assert.include(errors[0], 'being used by another process');
	});
});
