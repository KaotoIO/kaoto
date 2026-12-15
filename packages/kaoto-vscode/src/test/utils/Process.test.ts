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
import { runFileWithStatusBar } from '../../utils/Process';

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
