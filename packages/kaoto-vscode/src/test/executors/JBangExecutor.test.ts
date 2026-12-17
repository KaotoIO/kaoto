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
import { JBangExecutor } from '../../executors/JBangExecutor';
import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';
import { JBangService } from '../../services/JBangService';

suite('JBangExecutor - isAvailable', () => {
	const restores: (() => void)[] = [];
	let jbangRuns: string[];
	let executor: JBangExecutor;

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	/** Makes jbang succeed or fail, in turn, with the given results */
	function stubJBang(...succeeds: boolean[]): void {
		stub(JBangService, 'exec', async (args: string) => {
			jbangRuns.push(args);
			if (succeeds[jbangRuns.length - 1] ?? true) {
				return { stdout: '0.145.0', stderr: '' };
			}
			throw new Error('Command failed: jbang version');
		});
	}

	setup(() => {
		jbangRuns = [];
		executor = new JBangExecutor({ type: 'jbang', version: '4.18.5' });
		stub(KaotoOutputChannel, 'logError', () => {});
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	test('Should run jbang version once after it succeeded', async () => {
		stubJBang(true);

		assert.isTrue(await executor.isAvailable());
		assert.isTrue(await executor.isAvailable());

		assert.deepEqual(jbangRuns, ['version']);
	});

	test('Should share one jbang version between calls at the same time', async () => {
		stubJBang(true);

		const available = await Promise.all([executor.isAvailable(), executor.isAvailable()]);

		assert.deepEqual(available, [true, true]);
		assert.deepEqual(jbangRuns, ['version']);
	});

	test('Should run jbang version again after it failed', async () => {
		stubJBang(false, true);

		assert.isFalse(await executor.isAvailable());
		assert.isTrue(await executor.isAvailable());

		assert.deepEqual(jbangRuns, ['version', 'version']);
	});
});
