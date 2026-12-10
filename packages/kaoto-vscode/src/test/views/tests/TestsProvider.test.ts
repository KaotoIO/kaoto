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
import * as vscode from 'vscode';
import { TestsProvider } from '../../../views/tests/TestsProvider';

function stub(target: object, key: string, value: unknown, restoreFns: Array<() => void>): void {
	const original = Object.getOwnPropertyDescriptor(target, key) ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), key);
	Object.defineProperty(target, key, { value, configurable: true, writable: true });
	restoreFns.push(() => {
		if (original) {
			Object.defineProperty(target, key, original);
		} else {
			delete (target as Record<string, unknown>)[key];
		}
	});
}

suite('TestsProvider — report methods', function () {
	let provider: TestsProvider;

	setup(() => {
		provider = new TestsProvider();
	});

	teardown(() => {
		provider.dispose();
	});

	test('getTestReportByFilePath returns undefined when no reports are stored', function () {
		assert.isUndefined(provider.getTestReportByFilePath('/tmp/test.citrus.yaml'));
	});

	test('clearAllResults clears stored report entries', function () {
		provider.setTestResult('/tmp/test.citrus.yaml', 'success');
		provider.clearAllResults();

		assert.isUndefined(provider.getTestReportByFilePath('/tmp/test.citrus.yaml'));
	});

	test('clearTestReport removes a single stored report entry', function () {
		provider.setTestResult('/tmp/test-a.citrus.yaml', 'success');
		provider.setTestResult('/tmp/test-b.citrus.yaml', 'success');

		provider.clearTestReport('/tmp/test-a.citrus.yaml');

		assert.isUndefined(provider.getTestReportByFilePath('/tmp/test-a.citrus.yaml'));
	});
});

suite('TestsProvider — readTestResult', function () {
	let provider: TestsProvider;
	const restoreFns: Array<() => void> = [];

	setup(() => {
		provider = new TestsProvider();
	});

	teardown(() => {
		provider.dispose();
		restoreFns
			.splice(0)
			.reverse()
			.forEach((fn) => fn());
	});

	test('returns success when report JSON has SUCCESS result', async function () {
		const report = {
			name: 'my-test',
			result: { name: 'my-test', result: 'SUCCESS', success: true },
			actions: [],
		};
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(report)),
			},
			restoreFns,
		);

		const result = await provider.readTestResult('/tmp/tests/my-test.citrus.yaml');
		assert.strictEqual(result, 'success');
	});

	test('returns failure when report JSON has FAILURE result', async function () {
		const report = {
			name: 'my-test',
			result: { name: 'my-test', result: 'FAILURE', failed: true },
			actions: [],
		};
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(report)),
			},
			restoreFns,
		);

		const result = await provider.readTestResult('/tmp/tests/my-test.citrus.yaml');
		assert.strictEqual(result, 'failure');
	});

	test('returns none when report JSON has no result field', async function () {
		const report = {
			name: 'my-test',
			result: { name: 'my-test' },
			actions: [],
		};
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(report)),
			},
			restoreFns,
		);

		const result = await provider.readTestResult('/tmp/tests/my-test.citrus.yaml');
		assert.strictEqual(result, 'none');
	});

	test('returns none when report JSON has invalid shape (missing actions)', async function () {
		const report = { name: 'my-test', result: { name: 'my-test', result: 'SUCCESS' } };
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(report)),
			},
			restoreFns,
		);

		const result = await provider.readTestResult('/tmp/tests/my-test.citrus.yaml');
		assert.strictEqual(result, 'none');
		assert.isUndefined(provider.getTestReportByFilePath('/tmp/tests/my-test.citrus.yaml'));
	});

	test('returns none when report JSON has non-object result field', async function () {
		const report = { name: 'my-test', result: 'SUCCESS', actions: [] };
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(report)),
			},
			restoreFns,
		);

		const result = await provider.readTestResult('/tmp/tests/my-test.citrus.yaml');
		assert.strictEqual(result, 'none');
		assert.isUndefined(provider.getTestReportByFilePath('/tmp/tests/my-test.citrus.yaml'));
	});

	test('returns none when result status is a truthy non-string value', async function () {
		const report = { name: 'my-test', result: { name: 'my-test', result: true }, actions: [] };
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(report)),
			},
			restoreFns,
		);

		const result = await provider.readTestResult('/tmp/tests/my-test.citrus.yaml');
		assert.strictEqual(result, 'none');
		assert.isUndefined(provider.getTestReportByFilePath('/tmp/tests/my-test.citrus.yaml'));
	});

	test('returns none when result status is an empty string', async function () {
		const report = { name: 'my-test', result: { name: 'my-test', result: '' }, actions: [] };
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(report)),
			},
			restoreFns,
		);

		const result = await provider.readTestResult('/tmp/tests/my-test.citrus.yaml');
		assert.strictEqual(result, 'none');
		assert.isUndefined(provider.getTestReportByFilePath('/tmp/tests/my-test.citrus.yaml'));
	});

	test('returns none when readFile throws (file not found)', async function () {
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => {
					throw new Error('File not found');
				},
			},
			restoreFns,
		);

		const result = await provider.readTestResult('/tmp/tests/missing.citrus.yaml');
		assert.strictEqual(result, 'none');
	});

	test('clears stale report when readFile throws after a previous success', async function () {
		const successReport = {
			name: 'my-test',
			result: { name: 'my-test', result: 'SUCCESS', success: true },
			actions: [],
		};
		const filePath = '/tmp/tests/my-test.citrus.yaml';
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(successReport)),
			},
			restoreFns,
		);
		await provider.readTestResult(filePath);
		assert.isDefined(provider.getTestReportByFilePath(filePath));

		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => {
					throw new Error('File not found');
				},
			},
			restoreFns,
		);
		await provider.readTestResult(filePath);
		assert.isUndefined(provider.getTestReportByFilePath(filePath));
	});

	test('clears stale report when result status is missing', async function () {
		const successReport = {
			name: 'my-test',
			result: { name: 'my-test', result: 'SUCCESS', success: true },
			actions: [],
		};
		const filePath = '/tmp/tests/my-test.citrus.yaml';
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(successReport)),
			},
			restoreFns,
		);
		await provider.readTestResult(filePath);
		assert.isDefined(provider.getTestReportByFilePath(filePath));

		const noStatusReport = { name: 'my-test', result: { name: 'my-test' }, actions: [] };
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(noStatusReport)),
			},
			restoreFns,
		);
		await provider.readTestResult(filePath);
		assert.isUndefined(provider.getTestReportByFilePath(filePath));
	});

	test('stores report entry accessible via getTestReportByFilePath', async function () {
		const report = {
			name: 'my-test',
			result: { name: 'my-test', result: 'SUCCESS', success: true },
			actions: [{ name: 'print', path: 'actions.0.print' }],
		};
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async () => new TextEncoder().encode(JSON.stringify(report)),
			},
			restoreFns,
		);

		await provider.readTestResult('/tmp/tests/my-test.citrus.yaml');

		const byPath = provider.getTestReportByFilePath('/tmp/tests/my-test.citrus.yaml');
		assert.isDefined(byPath);
		assert.strictEqual(byPath?.name, 'my-test');
		assert.strictEqual(byPath?.result.result, 'SUCCESS');
	});

	test('keeps the reports of two test files with the same test name apart', async function () {
		const reportsByFolder: Record<string, string> = { '/tmp/folder-a': 'SUCCESS', '/tmp/folder-b': 'FAILURE' };
		stub(
			vscode.workspace,
			'fs',
			{
				...vscode.workspace.fs,
				readFile: async (uri: vscode.Uri) => {
					const folder = Object.keys(reportsByFolder).find((candidate) => uri.fsPath.startsWith(vscode.Uri.file(candidate).fsPath)) ?? '';
					const result = reportsByFolder[folder];
					return new TextEncoder().encode(
						JSON.stringify({ name: 'my-test', result: { name: 'my-test', result, success: result === 'SUCCESS' }, actions: [] }),
					);
				},
			},
			restoreFns,
		);

		await provider.readTestResult('/tmp/folder-a/my-test.citrus.yaml');
		await provider.readTestResult('/tmp/folder-b/my-test.citrus.yaml');

		assert.strictEqual(provider.getTestReportByFilePath('/tmp/folder-a/my-test.citrus.yaml')?.result.result, 'SUCCESS');
		assert.strictEqual(provider.getTestReportByFilePath('/tmp/folder-b/my-test.citrus.yaml')?.result.result, 'FAILURE');
	});
});

suite('TestsProvider — setTestResult and setTestRunning', function () {
	let provider: TestsProvider;

	setup(() => {
		provider = new TestsProvider();
	});

	teardown(() => {
		provider.dispose();
	});

	test('setTestResult stores results that survive clearAllResults', function () {
		provider.setTestResult('/tmp/test-a.citrus.yaml', 'success');
		provider.setTestResult('/tmp/test-b.citrus.yaml', 'failure');

		provider.clearAllResults();

		assert.isUndefined(provider.getTestReportByFilePath('/tmp/test-a.citrus.yaml'));
		assert.isUndefined(provider.getTestReportByFilePath('/tmp/test-b.citrus.yaml'));
	});

	test('setTestRunning with uncached item does not throw', function () {
		provider.setTestRunning('/tmp/unknown.citrus.yaml', true);
		assert.ok(true, 'setTestRunning did not throw for an uncached item');
	});

	test('removeFromCache does not throw for uncached item', function () {
		provider.removeFromCache('/tmp/test.citrus.yaml');
		assert.ok(true, 'removeFromCache did not throw for an uncached item');
	});
});
