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
import { JBangService } from '../../services/JBangService';

/** The turn and the sleep of the service, which only the tests reach */
const internals = JBangService as unknown as { nextTurn: Promise<void>; sleep: (ms: number) => Promise<void> };

suite('JBangService', () => {
	const restores: (() => void)[] = [];
	let sleeps: number[];
	let wakeUps: (() => void)[];
	let started: string[];

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	/** Runs the tests on the given platform, with a sleep that ends only when the test wakes it up */
	function runOn(platform: NodeJS.Platform): void {
		stub(process, 'platform', platform);
		stub(internals, 'nextTurn', Promise.resolve());
		stub(internals, 'sleep', (ms: number) => {
			sleeps.push(ms);
			return new Promise<void>((resolve) => wakeUps.push(resolve));
		});
	}

	function stubExec(fails: (command: string) => boolean = () => false): void {
		stub(childProcess, 'exec', (command: string, _options: unknown, callback: (error: Error | null, stdout: string, stderr: string) => void) => {
			started.push(command);
			callback(fails(command) ? new Error(`Command failed: ${command}`) : null, 'out', '');
		});
	}

	/** Starts jbangs that end only when the test ends them, in the order they started */
	function stubPendingExec(): (() => void)[] {
		const ends: (() => void)[] = [];
		stub(childProcess, 'exec', (command: string, _options: unknown, callback: (error: Error | null, stdout: string, stderr: string) => void) => {
			started.push(command);
			ends.push(() => callback(null, 'out', ''));
		});
		return ends;
	}

	const settle = () => new Promise((resolve) => setImmediate(resolve));

	setup(() => {
		sleeps = [];
		wakeUps = [];
		started = [];
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	test('Should start jbangs that ask at the same time 1.5 s apart on Windows', async () => {
		runOn('win32');
		stubExec();

		const runs = [JBangService.exec('version'), JBangService.exec('trust list'), JBangService.exec('plugin get')];
		await settle();
		assert.deepEqual(started, ['jbang version']);
		assert.deepEqual(sleeps, [1500]);

		wakeUps[0]();
		await settle();
		assert.deepEqual(started, ['jbang version', 'jbang trust list']);

		wakeUps[1]();
		await Promise.all(runs);
		assert.deepEqual(started, ['jbang version', 'jbang trust list', 'jbang plugin get']);
	});

	test('Should start the next jbang after 1.5 s while the one before still runs on Windows', async () => {
		runOn('win32');
		const ends = stubPendingExec();
		let firstEnded = false;

		const first = JBangService.exec('version').then((output) => {
			firstEnded = true;
			return output;
		});
		const second = JBangService.exec('trust list');
		await settle();
		wakeUps[0]();
		await settle();

		assert.deepEqual(started, ['jbang version', 'jbang trust list']);
		assert.isFalse(firstEnded, 'the first jbang should still be running');

		ends.forEach((end) => end());
		assert.deepEqual(await Promise.all([first, second]), [
			{ stdout: 'out', stderr: '' },
			{ stdout: 'out', stderr: '' },
		]);
	});

	test('Should start at once when the gap has passed on Windows', async () => {
		runOn('win32');
		stubExec();
		await JBangService.exec('version');
		wakeUps[0]();
		await settle();

		await JBangService.exec('trust list');

		assert.deepEqual(started, ['jbang version', 'jbang trust list']);
	});

	for (const platform of ['linux', 'darwin'] as const) {
		test(`Should never wait on ${platform}`, async () => {
			runOn(platform);
			stubExec();

			await Promise.all([JBangService.exec('version'), JBangService.exec('trust list'), JBangService.exec('plugin get')]);

			assert.deepEqual(sleeps, []);
			assert.lengthOf(started, 3);
		});
	}

	test('Should give the jbang after a failing one only its own turn', async () => {
		runOn('win32');
		stubExec((command) => command === 'jbang version');

		const runs = Promise.allSettled([JBangService.exec('version'), JBangService.exec('trust list')]);
		await settle();
		wakeUps[0]();

		assert.deepEqual(
			(await runs).map((result) => result.status),
			['rejected', 'fulfilled'],
		);
		assert.deepEqual(sleeps, [1500, 1500]);
	});

	test('Should run jbang in a shell with the output of it', async () => {
		runOn('linux');
		stubExec();

		const output = await JBangService.exec('version');

		assert.deepEqual(started, ['jbang version']);
		assert.deepEqual(output, { stdout: 'out', stderr: '' });
	});

	test('Should run jbang without a shell for an argument list', async () => {
		runOn('linux');
		let cwd: string | undefined;
		stub(
			childProcess,
			'execFile',
			(file: string, args: string[], options: { cwd?: string }, callback: (error: Error | null, stdout: string, stderr: string) => void) => {
				started.push(`${file} ${args.join(' ')}`);
				cwd = options.cwd;
				callback(null, '[]', '');
			},
		);

		const output = await JBangService.execFile(['camel@apache/camel', 'infra', 'list', '--json'], { cwd: '/work' });

		assert.deepEqual(started, ['jbang camel@apache/camel infra list --json']);
		assert.equal(cwd, '/work');
		assert.deepEqual(output, { stdout: '[]', stderr: '' });
	});

	/** Windows without a jbang.exe: Node finds no jbang.cmd unless cmd.exe looks for it */
	function stubExecFileWithoutJBangExe(): void {
		stub(childProcess, 'execFile', () => {
			throw Object.assign(new Error('spawn jbang ENOENT'), { code: 'ENOENT' });
		});
	}

	test('Should run jbang through cmd.exe for an argument list on Windows, where jbang can be jbang.cmd', async () => {
		runOn('win32');
		stubExecFileWithoutJBangExe();
		let cwd: string | undefined;
		stub(childProcess, 'exec', (command: string, options: { cwd?: string }, callback: (error: Error | null, stdout: string, stderr: string) => void) => {
			started.push(command);
			cwd = options.cwd;
			callback(null, '[]', '');
		});

		const output = await JBangService.execFile(['-Dcamel.jbang.version=4.18.5', 'camel@apache/camel', 'infra', 'list', '--json'], {
			cwd: 'C:\\work',
		});

		assert.deepEqual(started, ['jbang "-Dcamel.jbang.version=4.18.5" "camel@apache/camel" "infra" "list" "--json"']);
		assert.equal(cwd, 'C:\\work');
		assert.deepEqual(sleeps, [1500]);
		assert.deepEqual(output, { stdout: '[]', stderr: '' });
	});

	test('Should keep &, |, <, >, ( and spaces of an argument from cmd.exe on Windows', async () => {
		runOn('win32');
		stubExecFileWithoutJBangExe();
		stubExec();

		await JBangService.execFile(['--name=R&D|ops', '<in>', '(group)', 'with space']);

		assert.deepEqual(started, ['jbang "--name=R&D|ops" "<in>" "(group)" "with space"']);
	});

	test('Should double the backslashes that end an argument on Windows, so that they do not escape its closing quote', async () => {
		runOn('win32');
		stubExecFileWithoutJBangExe();
		stubExec();

		await JBangService.execFile(['--dir=C:\\cache\\']);

		assert.deepEqual(started, ['jbang "--dir=C:\\cache\\\\"']);
	});

	for (const [name, character] of [
		['a double quote', '"'],
		['a percent sign', '%'],
		['an exclamation mark', '!'],
		['a caret', '^'],
		['a line feed', '\n'],
		['a carriage return', '\r'],
	]) {
		test(`Should refuse an argument with ${name} on Windows, which cmd.exe changes even inside quotes, without taking a turn`, async () => {
			runOn('win32');
			stubExecFileWithoutJBangExe();
			stubExec();

			const error = await JBangService.execFile(['infra', 'run', `--name=a${character}b`]).then(
				() => assert.fail(`an argument with ${name} should be refused`),
				(rejection: Error) => rejection,
			);

			assert.include(error.message, 'cmd.exe');
			assert.deepEqual(started, []);
			assert.deepEqual(sleeps, []);
		});
	}

	test('Should reject with the error and stderr of a failing jbang', async () => {
		runOn('linux');
		stub(childProcess, 'exec', (_command: string, _options: unknown, callback: (error: Error | null, stdout: string, stderr: string) => void) => {
			callback(Object.assign(new Error('Command failed: jbang version\nlocked'), { code: 1 }), '', 'locked');
		});

		const error = await JBangService.exec('version').then(
			() => assert.fail('jbang version should have failed'),
			(rejection: Error & { stderr?: string }) => rejection,
		);

		assert.include(error.message, 'locked');
		assert.equal(error.stderr, 'locked');
	});
});
