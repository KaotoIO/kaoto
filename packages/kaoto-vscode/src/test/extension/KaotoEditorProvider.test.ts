/**
 * Licensed to the Apache Software Foundation (ASF) under one or more
 * contributor license agreements.  See the NOTICE file distributed with
 * this work for additional information regarding copyright ownership.
 * The ASF licenses this file to You under the Apache License, Version 2.0
 * (the "License"); you may not use this file except in compliance with
 * the License.  You may obtain a copy of the License at
 *
 *      https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { deepStrictEqual, equal, ok, rejects } from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { createEventBus, createPostMessageBridge, type ContentSnapshot, type SetContentRequest } from '@kaoto/kaoto/host-bridge';
import { COMMAND_TESTS_GET_REPORT } from '../../constants';
import { KaotoEditorProvider, type KaotoEditorProviderTimeouts } from '../../extension/KaotoEditorProvider';
import { TestReportEvents } from '../../services/TestReportEvents';
import { getExtensionUri } from '../utils/TestSetup';

suite('Native Kaoto text document provider', () => {
	let caseNumber = 0;
	let root: vscode.Uri;
	let diskRoot: vscode.Uri;
	let fileSystem: vscode.Disposable;
	let fileChanges: vscode.EventEmitter<vscode.FileChangeEvent[]>;
	let provider: KaotoEditorProvider;
	let document: vscode.TextDocument;
	let fixture: ReturnType<typeof editorFixture>;
	let cancellation: vscode.CancellationTokenSource;
	const toDisk = (uri: vscode.Uri) => vscode.Uri.joinPath(diskRoot, uri.path);
	const originalWrite = (uri: vscode.Uri, bytes: Uint8Array) => vscode.workspace.fs.writeFile(toDisk(uri), bytes);
	let writeFile = originalWrite;
	const subscriptions: vscode.Disposable[] = [];

	setup(async () => {
		diskRoot = vscode.Uri.file(await mkdtemp(path.join(os.tmpdir(), 'kaoto-provider-')));
		root = vscode.Uri.parse(`kaoto-provider-test://workspace-${++caseNumber}/`);
		writeFile = originalWrite;
		fileChanges = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
		fileSystem = vscode.workspace.registerFileSystemProvider(
			root.scheme,
			{
				onDidChangeFile: fileChanges.event,
				watch: () => ({ dispose() {} }),
				stat: (uri) => vscode.workspace.fs.stat(toDisk(uri)),
				readDirectory: (uri) => vscode.workspace.fs.readDirectory(toDisk(uri)),
				readFile: (uri) => vscode.workspace.fs.readFile(toDisk(uri)),
				writeFile: (uri, bytes) => writeFile(uri, bytes),
				createDirectory: (uri) => vscode.workspace.fs.createDirectory(toDisk(uri)),
				delete: (uri, options) => vscode.workspace.fs.delete(toDisk(uri), options),
				rename: (from, to, options) => vscode.workspace.fs.rename(toDisk(from), toDisk(to), options),
			},
			{ isCaseSensitive: true },
		);
		await originalWrite(vscode.Uri.joinPath(root, 'route.yaml'), new TextEncoder().encode('original'));
		provider = new KaotoEditorProvider({ extensionUri: getExtensionUri() });
		cancellation = new vscode.CancellationTokenSource();
	});
	teardown(async () => {
		writeFile = originalWrite;
		subscriptions.splice(0).forEach((item) => item.dispose());
		fixture?.dispose();
		provider.dispose();
		cancellation.dispose();
		for (const source of vscode.workspace.textDocuments) {
			if (source.uri.authority === root.authority && source.isDirty) {
				await source.save();
			}
		}
		// Close every test tab, text or custom, from any case. The fixtures are deliberately not named *.camel.yaml:
		// VS Code would open the real Kaoto custom editor for them, sometimes after the whole suite has finished.
		const testTabs = vscode.window.tabGroups.all
			.flatMap((group) => group.tabs)
			.filter(({ input }) => (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) && input.uri.scheme === root.scheme);
		await vscode.window.tabGroups.close(testTabs);
		fileSystem.dispose();
		fileChanges.dispose();
		await vscode.workspace.fs.delete(diskRoot, { recursive: true });
	});

	async function open() {
		document = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'route.yaml'));
		fixture = editorFixture();
		await provider.resolveCustomTextEditor(document, fixture.panel, cancellation.token);
		await fixture.connect();
	}
	/** Replaces the provider with one that gives up on an unresponsive canvas quickly. */
	function useShortDeadlines(timeouts: Partial<KaotoEditorProviderTimeouts> = {}) {
		provider.dispose();
		provider = new KaotoEditorProvider({ extensionUri: getExtensionUri() }, undefined, { saveSnapshotMs: 200, hostUpdateMs: 200, ...timeouts });
	}
	async function editSource(content: string, source = document) {
		const edit = new vscode.WorkspaceEdit();
		edit.replace(source.uri, new vscode.Range(source.positionAt(0), source.positionAt(source.getText().length)), content);
		ok(await vscode.workspace.applyEdit(edit));
	}

	test('initializes the canvas with the current unsaved text document', async () => {
		document = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'route.yaml'));
		await editSource('already edited');
		await open();
		equal(fixture.content.content, 'already edited');
		equal(fixture.requests[0].reason, 'init');
		ok(document.isDirty);
		equal(await read(document.uri), 'original');
	});

	test('initializes an empty document exactly once after ready', async () => {
		await originalWrite(vscode.Uri.joinPath(root, 'route.yaml'), new Uint8Array());
		await open();
		equal(fixture.requests[0].content, '');
		fixture.bus.emit('editor:ready', null);
		await fixture.flush();
		equal(fixture.requests.length, 1);
		equal(provider.activeDocumentUri?.toString(), document.uri.toString());
	});

	test('retains a source edit made before the webview handshake', async () => {
		document = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'route.yaml'));
		fixture = editorFixture();
		await provider.resolveCustomTextEditor(document, fixture.panel, cancellation.token);
		await editSource('before ready');
		await fixture.connect();
		await eventually(() => fixture.content.content === 'before ready');
	});

	test('initializes cleanly when the source was saved before the webview handshake', async () => {
		document = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'route.yaml'));
		fixture = editorFixture();
		await provider.resolveCustomTextEditor(document, fixture.panel, cancellation.token);
		await editSource('saved before ready');
		ok(await document.save());
		await fixture.connect();
		await eventually(() => fixture.content.content === 'saved before ready');
		ok(!document.isDirty);
	});

	test('initializes a new session from the text document, not from a dropped source update', async () => {
		await open();
		const started = deferred<void>();
		const finish = deferred<void>();
		fixture.applying = async () => {
			fixture.applying = undefined;
			started.resolve();
			await finish.promise;
		};
		try {
			await editSource('edited during reload');
			await started.promise;
			await fixture.reconnect();
		} finally {
			finish.resolve();
		}
		const init = fixture.requests.filter(({ reason }) => reason === 'init').at(-1);
		equal(init?.content, document.getText());
		equal(fixture.content.content, 'edited during reload');
	});

	test('canvas edits dirty the shared source without saving or echoing them', async () => {
		await open();
		fixture.edit('step with an ID', 1);
		await eventually(() => document.getText() === 'step with an ID' && document.isDirty);
		equal(await read(document.uri), 'original');
		equal(fixture.requests.length, 1);
		await editSource('source edit');
		await eventually(() => fixture.content.content === 'source edit');
		fixture.edit('another canvas edit', fixture.content.revision + 1);
		await eventually(() => document.getText() === 'another canvas edit');
		equal(fixture.requests.length, 2, 'only the actual source edit should return to the canvas');
	});

	for (const origin of ['canvas', 'source'] as const) {
		test(`undoing all ${origin} changes clears the shared dirty state without saving`, async () => {
			await open();
			await vscode.window.showTextDocument(document);
			const tab = vscode.window.tabGroups.activeTabGroup.activeTab!;
			let writes = 0;
			writeFile = async (uri, bytes) => {
				writes++;
				await originalWrite(uri, bytes);
			};
			if (origin === 'canvas') {
				fixture.edit('edited', 1);
			} else {
				ok(await vscode.window.activeTextEditor!.edit((builder) => builder.replace(new vscode.Range(0, 0, 0, 8), 'edited')));
			}
			await eventually(() => document.isDirty && fixture.content.content === 'edited');
			if (origin === 'canvas') {
				await fixture.bus.request('editor:undoRedo:apply', { command: 'undo', revision: fixture.content.revision });
			} else {
				await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
				await vscode.commands.executeCommand('undo');
			}
			await eventually(
				() => document.getText() === 'original' && !tab.isDirty && fixture.content.content === 'original',
				() => JSON.stringify({ content: document.getText(), documentDirty: document.isDirty, tabDirty: tab.isDirty, canvas: fixture.content }),
			);
			equal(writes, 0, 'Undo must not save the file');
			if (origin === 'canvas') {
				await fixture.bus.request('editor:undoRedo:apply', { command: 'redo', revision: fixture.content.revision });
			} else {
				await vscode.commands.executeCommand('redo');
			}
			await eventually(() => document.getText() === 'edited' && tab.isDirty && fixture.content.content === 'edited');
		});
	}

	test('rejects a history request after another document becomes active', async () => {
		await open();
		fixture.edit('edited', 1);
		await eventually(() => document.getText() === 'edited');
		const otherUri = vscode.Uri.joinPath(root, 'other.yaml');
		await originalWrite(otherUri, new TextEncoder().encode('other original'));
		const other = await vscode.workspace.openTextDocument(otherUri);
		await vscode.window.showTextDocument(other);
		await editSource('other edited', other);
		await rejects(fixture.bus.request('editor:undoRedo:apply', { command: 'undo', revision: 1 }), { code: 'NOT_READY' });
		equal(other.getText(), 'other edited');
		equal(document.getText(), 'edited');
	});

	test('keeps native history across save and returns to the saved position on Redo', async () => {
		await open();
		await vscode.window.showTextDocument(document);
		const tab = vscode.window.tabGroups.activeTabGroup.activeTab!;
		fixture.edit('saved edit', 1);
		await eventually(() => document.getText() === 'saved edit');
		let writes = 0;
		writeFile = async (uri, bytes) => {
			writes++;
			await originalWrite(uri, bytes);
		};
		ok(await document.save());
		await eventually(() => !tab.isDirty);
		await fixture.bus.request('editor:undoRedo:apply', { command: 'undo', revision: fixture.content.revision });
		await eventually(() => document.getText() === 'original' && tab.isDirty && fixture.content.content === 'original');
		equal(await read(document.uri), 'saved edit');
		await fixture.bus.request('editor:undoRedo:apply', { command: 'redo', revision: fixture.content.revision });
		await eventually(() => document.getText() === 'saved edit' && !tab.isDirty && fixture.content.content === 'saved edit');
		equal(writes, 1, 'History navigation must not save again');
	});

	test('undoes interleaved canvas and source edits in native order', async () => {
		await open();
		await vscode.window.showTextDocument(document);
		fixture.edit('canvas edit', 1);
		await eventually(() => document.getText() === 'canvas edit');
		await editSource('source edit');
		await eventually(() => fixture.content.content === 'source edit');
		await fixture.bus.request('editor:undoRedo:apply', { command: 'undo', revision: fixture.content.revision });
		await eventually(() => document.getText() === 'canvas edit' && fixture.content.content === 'canvas edit');
		await fixture.bus.request('editor:undoRedo:apply', { command: 'undo', revision: fixture.content.revision });
		await eventually(() => document.getText() === 'original' && !document.isDirty && fixture.content.content === 'original');
	});

	test('rejects a history request from an outdated canvas revision', async () => {
		await open();
		await vscode.window.showTextDocument(document);
		fixture.edit('edited', 1);
		await eventually(() => document.getText() === 'edited');
		await rejects(fixture.bus.request('editor:undoRedo:apply', { command: 'undo', revision: 0 }), { code: 'NOT_READY' });
		equal(document.getText(), 'edited');
	});

	test('preserves source line endings and changes only the edited text', async () => {
		await originalWrite(vscode.Uri.joinPath(root, 'route.yaml'), new TextEncoder().encode('id: old\r\nnext: unchanged\r\n'));
		await open();
		const edits: vscode.TextDocumentContentChangeEvent[] = [];
		subscriptions.push(
			vscode.workspace.onDidChangeTextDocument((event) => {
				if (event.document === document) {
					edits.push(...event.contentChanges);
				}
			}),
		);
		fixture.edit('id: changed\nnext: unchanged\n', 1);
		await eventually(() => document.getText() === 'id: changed\r\nnext: unchanged\r\n');
		equal(fixture.requests.length, 1);
		equal(edits.length, 1);
		ok(new vscode.Range(0, 4, 0, 7).contains(edits[0].range));
		ok(await document.save());
		equal(await read(document.uri), 'id: changed\r\nnext: unchanged\r\n');
		ok(!document.isDirty);
	});

	test('saves canvas edits using the native document encoding', async () => {
		const uri = vscode.Uri.joinPath(root, 'route.yaml');
		await originalWrite(uri, await vscode.workspace.encode('id: café', { encoding: 'utf16le' }));
		await open();
		equal(document.encoding, 'utf16le');
		fixture.edit('id: naïve', 1);
		await eventually(() => document.isDirty);
		ok(await document.save());
		equal(await vscode.workspace.decode(await vscode.workspace.fs.readFile(uri), { encoding: document.encoding }), 'id: naïve');
		ok(!document.isDirty);
	});

	for (const origin of ['canvas', 'source'] as const) {
		test(`saving a ${origin} edit clears the dirty state after persistence`, async () => {
			await open();
			if (origin === 'canvas') {
				fixture.edit('edited', 1);
			} else {
				await editSource('edited');
			}
			await eventually(() => document.isDirty && document.getText() === 'edited' && fixture.content.content === 'edited');
			ok(await document.save());
			equal(await read(document.uri), 'edited');
			ok(!document.isDirty);
		});
	}

	test('flushes a pending canvas snapshot before a native save', async () => {
		await open();
		await editSource('first edit');
		await eventually(() => fixture.content.content === 'first edit');
		fixture.getSnapshot = () => ({ content: 'latest canvas edit', revision: 2 });
		ok(await document.save());
		equal(await read(document.uri), 'latest canvas edit');
		equal(document.getText(), 'latest canvas edit');
		ok(!document.isDirty);
	});

	for (const origin of ['canvas', 'source'] as const) {
		test(`a newer ${origin} edit remains dirty during a slow native save`, async () => {
			await open();
			await vscode.window.showTextDocument(document);
			const tab = vscode.window.tabGroups.activeTabGroup.activeTab!;
			fixture.edit('A', 4);
			await eventually(() => document.getText() === 'A' && document.isDirty);
			const started = deferred<void>();
			const finish = deferred<void>();
			writeFile = async (uri, bytes) => {
				started.resolve();
				await finish.promise;
				await originalWrite(uri, bytes);
			};
			const saving = document.save();
			try {
				await started.promise;
				if (origin === 'canvas') {
					fixture.edit('B', 5);
				} else {
					await editSource('B');
				}
				await eventually(() => document.getText() === 'B' && fixture.content.content === 'B');
				finish.resolve();
				await saving;
				equal(await read(document.uri), 'A');
				ok(tab.isDirty);
				equal(document.getText(), 'B');
			} finally {
				finish.resolve();
				await saving;
			}
		});
	}

	test('failed writes leave both representations dirty and a later save can succeed', async () => {
		await open();
		fixture.edit('edited', 1);
		await eventually(() => document.isDirty);
		writeFile = async () => {
			throw vscode.FileSystemError.NoPermissions();
		};
		equal(await document.save(), false);
		ok(document.isDirty);
		equal(await read(document.uri), 'original');
		writeFile = originalWrite;
		ok(await document.save());
		equal(await read(document.uri), 'edited');
		ok(!document.isDirty);
	});

	test('native save participants update the canvas with the content actually saved', async () => {
		await open();
		fixture.edit('before formatting', 1);
		await eventually(() => document.isDirty);
		subscriptions.push(
			vscode.workspace.onWillSaveTextDocument((event) => {
				if (event.document === document) {
					event.waitUntil(Promise.resolve([vscode.TextEdit.replace(new vscode.Range(0, 0, 0, document.getText().length), 'formatted')]));
				}
			}),
		);
		ok(await document.save());
		await eventually(() => fixture.content.content === 'formatted');
		equal(await read(document.uri), 'formatted');
		ok(!document.isDirty);
	});

	test('external disk updates refresh a clean canvas without making it dirty', async () => {
		await open();
		await originalWrite(document.uri, new TextEncoder().encode('external edit'));
		fileChanges.fire([{ type: vscode.FileChangeType.Changed, uri: document.uri }]);
		await eventually(() => document.getText() === 'external edit' && fixture.content.content === 'external edit');
		ok(!document.isDirty);
	});

	test('sends only the newest source edit once the canvas is free', async () => {
		await open();
		const started = deferred<void>();
		const finish = deferred<void>();
		fixture.applying = async () => {
			fixture.applying = undefined;
			started.resolve();
			await finish.promise;
		};
		try {
			await editSource('t');
			await started.promise;
			await editSource('ti');
			await editSource('tim');
			await editSource('timer');
		} finally {
			finish.resolve();
		}
		await eventually(() => fixture.content.content === 'timer');
		await fixture.flush();
		const updates = fixture.requests.filter(({ reason }) => reason !== 'init').map(({ content }) => content);
		equal(JSON.stringify(updates), JSON.stringify(['t', 'timer']));
	});

	test('a newer source edit wins over a pending canvas snapshot', async () => {
		await open();
		fixture.edit('A', 1);
		await eventually(() => document.isDirty);
		const started = deferred<void>();
		const finish = deferred<void>();
		fixture.getSnapshot = async () => {
			const snapshot = { ...fixture.content };
			started.resolve();
			await finish.promise;
			return snapshot;
		};
		const saving = document.save();
		try {
			await started.promise;
			await editSource('newer source edit');
			finish.resolve();
			await saving;
			await eventually(() => fixture.content.content === 'newer source edit');
			equal(document.getText(), 'newer source edit');
		} finally {
			finish.resolve();
			await saving;
		}
	});

	test('persists the save snapshot when a canvas edit supersedes it', async () => {
		await open();
		await vscode.window.showTextDocument(document);
		const tab = vscode.window.tabGroups.activeTabGroup.activeTab!;
		fixture.edit('A', 1);
		await eventually(() => document.isDirty);
		fixture.getSnapshot = async () => {
			const snapshot = { ...fixture.content };
			fixture.edit('B', 2);
			await fixture.flush();
			return snapshot;
		};
		const started = deferred<void>();
		const finish = deferred<void>();
		writeFile = async (uri, bytes) => {
			started.resolve();
			await finish.promise;
			await originalWrite(uri, bytes);
		};
		const saving = document.save();
		try {
			await started.promise;
			fixture.edit('C', 3);
			await eventually(() => document.getText() === 'C');
			finish.resolve();
			await saving;
			equal(await read(document.uri), 'B');
			equal(document.getText(), 'C');
			ok(tab.isDirty);
		} finally {
			finish.resolve();
			await saving;
		}
	});

	test('a canvas that never answers the save snapshot does not fail the save or block later work', async () => {
		useShortDeadlines();
		await open();
		fixture.edit('A', 1);
		await eventually(() => document.getText() === 'A' && document.isDirty);
		fixture.getSnapshot = () => new Promise<ContentSnapshot>(() => {});
		const started = Date.now();
		ok(await document.save());
		ok(Date.now() - started < 1_500, 'The save exceeded the VS Code save participant timeout');
		equal(await read(document.uri), 'A');
		equal(document.getText(), 'A');
		ok(!document.isDirty);

		fixture.getSnapshot = () => ({ ...fixture.content });
		await editSource('B');
		await eventually(() => fixture.content.content === 'B');
		fixture.edit('C', 5);
		await eventually(() => document.getText() === 'C' && document.isDirty);
		ok(await document.save());
		equal(await read(document.uri), 'C');
	});

	test('a canvas that never applies a host update does not block later edits or saves', async () => {
		useShortDeadlines();
		await open();
		fixture.applying = () => {
			fixture.applying = undefined;
			return new Promise<void>(() => {});
		};
		await editSource('stalled');
		await eventually(() => fixture.requests.some(({ reason }) => reason === 'hostUpdate'));
		await editSource('after stall');
		await eventually(() => fixture.content.content === 'after stall');
		fixture.edit('saved', 5);
		await eventually(() => document.getText() === 'saved' && document.isDirty);
		ok(await document.save());
		equal(await read(document.uri), 'saved');
	});

	test('saving while a host update is stalled completes within the save budget and preserves native text', async () => {
		// The host update outlives the whole test, so only the save deadline can end the wait behind it.
		useShortDeadlines({ hostUpdateMs: 10_000 });
		await open();
		fixture.edit('initial', 1);
		await eventually(() => document.getText() === 'initial' && document.isDirty);
		ok(await document.save());

		fixture.applying = () => new Promise<void>(() => {});
		await editSource('native change while stalled');
		await eventually(() => fixture.requests.some(({ reason }) => reason === 'hostUpdate'));
		const started = Date.now();
		ok(await document.save());
		ok(Date.now() - started < 1_500, 'The save exceeded the VS Code save participant timeout');
		equal(await read(document.uri), 'native change while stalled');
		equal(document.getText(), 'native change while stalled');
	});

	test('a save waits for a canvas snapshot write that outlives the save deadline', async () => {
		useShortDeadlines();
		await open();
		await editSource('native edit');
		await eventually(() => fixture.content.content === 'native edit');
		fixture.getSnapshot = () => ({ content: 'canvas snapshot', revision: 2 });
		// The source write starts before the deadline and finishes after it
		const applyEdit = vscode.workspace.applyEdit;
		const slowApplyEdit: typeof applyEdit = async (...args) => {
			await new Promise((resolve) => setTimeout(resolve, 400));
			return applyEdit(...args);
		};
		vscode.workspace.applyEdit = slowApplyEdit;
		try {
			ok(await document.save());
		} finally {
			vscode.workspace.applyEdit = applyEdit;
		}
		equal(await read(document.uri), 'canvas snapshot');
		equal(document.getText(), 'canvas snapshot');
		ok(!document.isDirty);
	});

	test('a save snapshot does not overwrite native text when host update was not applied', async () => {
		// The save waits for the host update to time out, so only the applied-version check can protect the native text.
		useShortDeadlines({ saveSnapshotMs: 10_000 });
		await open();
		fixture.edit('initial', 1);
		await eventually(() => document.getText() === 'initial' && document.isDirty);
		ok(await document.save());

		fixture.applying = () => new Promise<void>(() => {});
		await editSource('newer native');
		await eventually(() => fixture.requests.some(({ reason }) => reason === 'hostUpdate'));
		// The canvas still answers with its old content at the same revision
		fixture.getSnapshot = () => ({ content: 'initial', revision: 1 });
		ok(await document.save());
		equal(await read(document.uri), 'newer native');
		equal(document.getText(), 'newer native');
	});

	test('a canvas change does not overwrite native text while a host update was not applied', async () => {
		useShortDeadlines({ saveSnapshotMs: 10_000 });
		await open();
		fixture.applying = () => new Promise<void>(() => {});
		await editSource('newer native');
		await eventually(() => fixture.requests.some(({ reason }) => reason === 'hostUpdate'));
		// The canvas never received the native edit, so this change builds on its old content
		fixture.edit('old canvas with an edit', 1);
		await fixture.flush();
		// The save runs after the stalled host update times out and the canvas change is processed
		ok(await document.save());
		equal(await read(document.uri), 'newer native');
		equal(document.getText(), 'newer native');
	});

	test('a source edit made during initialization is not counted as applied when its host update stalls', async () => {
		useShortDeadlines({ saveSnapshotMs: 10_000 });
		await open();
		fixture.applying = async () => {
			// The first request is the init: edit the source while it is in flight, then stall its host update.
			fixture.applying = () => new Promise<void>(() => {});
			await editSource('native during init');
		};
		await fixture.reconnect();
		await eventually(() => fixture.requests.some(({ reason }) => reason === 'hostUpdate'));
		ok(await document.save());
		equal(await read(document.uri), 'native during init');
		equal(document.getText(), 'native during init');
	});

	test('a canvas change is synchronized after a host update the canvas already held', async () => {
		await open();
		const release = deferred<void>();
		fixture.applying = () => release.promise;
		await editSource('first');
		await eventually(() => fixture.requests.some(({ content }) => content === 'first'));
		// The newest edit returns to the content the canvas is applying, so the canvas answers `applied: false`
		await editSource('second');
		await editSource('first');
		fixture.applying = undefined;
		release.resolve();
		await eventually(() => fixture.requests.filter(({ content }) => content === 'first').length === 2);
		await fixture.flush();

		fixture.edit('canvas edit', fixture.content.revision + 1);
		await eventually(() => document.getText() === 'canvas edit');
	});

	test('closing the canvas keeps the unsaved source available for reopening', async () => {
		await open();
		fixture.edit('unsaved content', 1);
		await eventually(() => document.getText() === 'unsaved content' && document.isDirty);
		fixture.dispose();
		await editSource('edited with canvas closed');
		await open();
		equal(fixture.content.content, 'edited with canvas closed');
		ok(document.isDirty);
	});

	test('closing the canvas flushes edits queued behind a pending save snapshot', async () => {
		await open();
		fixture.edit('A', 1);
		await eventually(() => document.isDirty);
		const started = deferred<void>();
		const finish = deferred<void>();
		fixture.getSnapshot = async () => {
			started.resolve();
			await finish.promise;
			return { content: 'A', revision: 1 };
		};
		const saving = document.save();
		try {
			await started.promise;
			fixture.edit('B', 2);
			await fixture.flush();
			fixture.dispose();
			await open();
			equal(document.getText(), 'B');
			equal(fixture.content.content, 'B');
		} finally {
			finish.resolve();
			await saving;
		}
	});

	test('drops unrelated and stale messages without closing the live document session', async () => {
		await open();
		fixture.receive({ unrelated: 'browser message' });
		fixture.receive({ protocol: 'kaoto-host-bridge', version: 1, kind: 'event', sessionId: 'retired', name: 'editor:ready', payload: null });
		fixture.edit('still connected', 1);
		await eventually(() => document.getText() === 'still connected');
	});

	test('closing a disconnected canvas releases its document for reopening', async () => {
		await open();
		fixture.panel.webview.postMessage = async () => false;
		await editSource('kept after disconnect');
		await eventually(() => provider.activeDocumentUri === undefined);
		fixture.dispose();
		await open();
		equal(fixture.content.content, 'kept after disconnect');
		ok(document.isDirty);
	});

	test('installs host services before loading HTML and uses the existing mount and assets', async () => {
		await open();
		const settings = await fixture.bus.request('editor:settings:get', null);
		ok(settings.settings.catalogUrl?.includes('/dist/webview/editors/kaoto/camel-catalog/index.json'));
		ok(fixture.panel.webview.html.includes('id="kaoto-editor"'));
		ok(fixture.panel.webview.html.includes('/dist/webview/KaotoEditor.css"'));
		ok(fixture.panel.webview.html.includes('type="module"'));
		ok(fixture.panel.webview.html.includes('/dist/webview/KaotoEditor.js"'));
		const shimAt = fixture.panel.webview.html.indexOf('/dist/webview/kaoto-host-shim.js"');
		ok(shimAt !== -1, 'the host shim script is present');
		ok(shimAt < fixture.panel.webview.html.indexOf('type="module"'), 'the host shim loads before the editor module');
		ok(fixture.panel.webview.html.includes('class="cds--loading"'), 'the shell draws the Carbon spinner of the editor');
		ok(!fixture.panel.webview.html.includes('role="status"'));
		ok(fixture.panel.webview.html.includes('Loading Kaoto'));
		ok(fixture.panel.webview.html.includes('class="kaoto-loading"'));
		ok(!fixture.panel.webview.html.includes('__KAOTO_'));
		deepStrictEqual(fixture.panel.webview.options.localResourceRoots?.map(String), [vscode.Uri.joinPath(getExtensionUri(), 'dist').toString()]);
		await fixture.bus.request('editor:resource:save', { path: 'schema.xsd', content: 'context' });
		equal(await read(vscode.Uri.joinPath(root, 'schema.xsd')), 'context');
	});

	test('different documents have independent dirty states and saves', async () => {
		await open();
		const otherUri = vscode.Uri.joinPath(root, 'other.yaml');
		await originalWrite(otherUri, new TextEncoder().encode('other original'));
		const other = await vscode.workspace.openTextDocument(otherUri);
		const otherFixture = editorFixture();
		try {
			await provider.resolveCustomTextEditor(other, otherFixture.panel, cancellation.token);
			await otherFixture.connect();
			fixture.edit('first edit', 1);
			otherFixture.edit('second edit', 1);
			await eventually(() => document.isDirty && other.isDirty);
			ok(await document.save());
			ok(!document.isDirty);
			ok(other.isDirty);
			equal(await read(otherUri), 'other original');
		} finally {
			otherFixture.dispose();
		}
	});

	test('follows the VS Code theme when the Kaoto color theme is auto', async function () {
		this.timeout(20_000);
		const kaoto = vscode.workspace.getConfiguration('kaoto');
		const workbench = vscode.workspace.getConfiguration('workbench');
		const previousScheme = kaoto.inspect<string>('colorTheme')?.globalValue;
		const previousTheme = workbench.inspect<string>('colorTheme')?.globalValue;
		await kaoto.update('colorTheme', 'auto', vscode.ConfigurationTarget.Global);
		await workbench.update('colorTheme', 'Default Light Modern', vscode.ConfigurationTarget.Global);
		try {
			await open();
			const schemes: string[] = [];
			subscriptions.push({ dispose: fixture.bus.on('host:settings:updated', ({ settings }) => schemes.push(String(settings.colorScheme))) });

			await workbench.update('colorTheme', 'Default Dark Modern', vscode.ConfigurationTarget.Global);
			await eventually(
				() => schemes.at(-1) === 'dark',
				() => `Expected the dark scheme after switching to a dark theme, got ${JSON.stringify(schemes)}`,
			);
			await workbench.update('colorTheme', 'Default Light Modern', vscode.ConfigurationTarget.Global);
			await eventually(
				() => schemes.at(-1) === 'light',
				() => `Expected the light scheme after switching to a light theme, got ${JSON.stringify(schemes)}`,
			);
		} finally {
			await workbench.update('colorTheme', previousTheme, vscode.ConfigurationTarget.Global);
			await kaoto.update('colorTheme', previousScheme, vscode.ConfigurationTarget.Global);
		}
	});

	test('draws the loader with a fixed Kaoto color theme regardless of the VS Code theme', async function () {
		this.timeout(20_000);
		const kaoto = vscode.workspace.getConfiguration('kaoto');
		const workbench = vscode.workspace.getConfiguration('workbench');
		const previousScheme = kaoto.inspect<string>('colorTheme')?.globalValue;
		const previousTheme = workbench.inspect<string>('colorTheme')?.globalValue;
		await workbench.update('colorTheme', 'Default Light Modern', vscode.ConfigurationTarget.Global);
		try {
			await kaoto.update('colorTheme', 'dark', vscode.ConfigurationTarget.Global);
			await open();
			ok(fixture.panel.webview.html.includes('data-theme-setting="dark"'));
		} finally {
			await workbench.update('colorTheme', previousTheme, vscode.ConfigurationTarget.Global);
			await kaoto.update('colorTheme', previousScheme, vscode.ConfigurationTarget.Global);
		}
	});

	suite('with the Vite dev server', () => {
		const origin = 'http://127.0.0.1:5273';
		const previousDevUrl = process.env['KAOTO_DEV_URL'];
		const originalFetch = globalThis.fetch;

		setup(() => {
			process.env['KAOTO_DEV_URL'] = `${origin}/`;
		});
		teardown(() => {
			globalThis.fetch = originalFetch;
			if (previousDevUrl === undefined) {
				delete process.env['KAOTO_DEV_URL'];
			} else {
				process.env['KAOTO_DEV_URL'] = previousDevUrl;
			}
		});

		test('loads the real editor page, with the scripts Vite injects, from the dev server', async () => {
			const page = new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(getExtensionUri(), '../ui/webview.html')));
			// What the Vite dev server adds to the page it serves
			const vitePage = page.replace(
				'<head>',
				'<head><script type="module" src="/@vite/client"></script><script type="module">import "/@react-refresh";</script>',
			);
			globalThis.fetch = async (url) => {
				equal(String(url), `${origin}/webview.html`);
				return new Response(vitePage);
			};

			await open();

			const html = fixture.panel.webview.html;
			ok(html.includes(`href="${origin}/src/webview/webview-shell.scss"`));
			ok(html.includes(`src="${origin}/src/webview/start.tsx"`));
			ok(html.includes(`src="${origin}/@vite/client"`));
			ok(html.includes(`data-resources-path-prefix="${origin}"`));
			ok(/<html lang="en" data-theme-setting="(light|dark)">/.test(html));
			ok(!html.replaceAll('__KAOTO_NONCE__', '').includes('__KAOTO_'), 'every value of the page is filled');
		});

		test('fails to open the editor when the dev server does not serve the page', async () => {
			globalThis.fetch = async () => new Response('', { status: 404, statusText: 'Not Found' });

			await rejects(open(), /Could not load Vite webview HTML: 404 Not Found/);
		});
	});

	test('rejects a second graphical panel for the same document', async () => {
		await open();
		const other = editorFixture();
		try {
			await rejects(provider.resolveCustomTextEditor(document, other.panel, cancellation.token), { code: 'NOT_READY' });
		} finally {
			other.dispose();
		}
	});

	/** Opens an editor for a file on disk, as test runs are reported by file system path. */
	async function openTestFileOnDisk(fileName: string) {
		const uri = vscode.Uri.joinPath(diskRoot, fileName);
		await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode('original'));
		const testDocument = await vscode.workspace.openTextDocument(uri);
		const editor = editorFixture();
		subscriptions.push({ dispose: () => editor.dispose() });
		await provider.resolveCustomTextEditor(testDocument, editor.panel, cancellation.token);
		await editor.connect();
		return { editor, filePath: testDocument.uri.fsPath, ...collectTestRunEvents(editor) };
	}
	function collectTestRunEvents(editor: ReturnType<typeof editorFixture>) {
		const started: unknown[] = [];
		const ready: unknown[] = [];
		editor.bus.on('host:testRun:started', (payload) => started.push(payload));
		editor.bus.on('host:testReport:ready', (payload) => ready.push(payload));
		return { started, ready };
	}

	test('forwards TestReportEvents to the editor of the test file that ran', async () => {
		const { editor, filePath, started, ready } = await openTestFileOnDisk('a-test.yaml');

		TestReportEvents.instance.fireTestRunStarted([filePath]);
		await editor.flush();
		equal(started.length, 1);
		equal(ready.length, 0);

		TestReportEvents.instance.fireTestReportReady([filePath]);
		await editor.flush();
		equal(ready.length, 1);
	});

	test('forwards TestReportEvents of a folder run to every editor of a test file in it', async () => {
		const first = await openTestFileOnDisk('a-test.yaml');
		const second = await openTestFileOnDisk('b-test.yaml');

		TestReportEvents.instance.fireTestRunStarted([first.filePath, second.filePath]);
		TestReportEvents.instance.fireTestReportReady([first.filePath, second.filePath]);
		await first.editor.flush();

		equal(first.started.length, 1);
		equal(first.ready.length, 1);
		equal(second.started.length, 1);
		equal(second.ready.length, 1);
	});

	test('does not forward TestReportEvents to the editor of another test file', async () => {
		const ran = await openTestFileOnDisk('a-test.yaml');
		const other = await openTestFileOnDisk('b-test.yaml');

		TestReportEvents.instance.fireTestRunStarted([ran.filePath]);
		TestReportEvents.instance.fireTestReportReady([ran.filePath]);
		await ran.editor.flush();

		equal(ran.started.length, 1);
		equal(ran.ready.length, 1);
		equal(other.started.length, 0);
		equal(other.ready.length, 0);
	});

	test('does not forward TestReportEvents to the editor of a document that is not on disk', async () => {
		await open();
		const { started, ready } = collectTestRunEvents(fixture);

		TestReportEvents.instance.fireTestRunStarted([document.uri.fsPath]);
		TestReportEvents.instance.fireTestReportReady([document.uri.fsPath]);
		await fixture.flush();

		equal(started.length, 0);
		equal(ready.length, 0);
	});

	test('resolves editor:testReport:get via the already-registered command', async () => {
		await open();
		const response = await fixture.bus.request('editor:testReport:get', null);
		equal(response.report, null);
	});

	test('answers editor:testReport:get with the report of the file each editor shows', async () => {
		const first = await openTestFileOnDisk('a-test.yaml');
		const second = await openTestFileOnDisk('b-test.yaml');
		const reportOf = (filePath: string) => ({ name: 'same-name', result: { name: 'same-name', result: filePath }, actions: [] });
		const executeCommand = vscode.commands.executeCommand;
		Object.defineProperty(vscode.commands, 'executeCommand', {
			configurable: true,
			writable: true,
			value: async (command: string, ...args: unknown[]) =>
				command === COMMAND_TESTS_GET_REPORT ? reportOf(args[0] as string) : executeCommand(command, ...args),
		});
		subscriptions.push({
			dispose: () => Object.defineProperty(vscode.commands, 'executeCommand', { configurable: true, writable: true, value: executeCommand }),
		});

		deepStrictEqual((await first.editor.bus.request('editor:testReport:get', null)).report, reportOf(first.filePath));
		deepStrictEqual((await second.editor.bus.request('editor:testReport:get', null)).report, reportOf(second.filePath));
	});
});

function editorFixture() {
	const incoming = new vscode.EventEmitter<unknown>();
	const closed = new vscode.EventEmitter<void>();
	const viewState = new vscode.EventEmitter<vscode.WebviewPanelOnDidChangeViewStateEvent>();
	let receive: ((message: unknown) => void) | undefined;
	let init = deferred<void>();
	const value = {
		bus: createEventBus({ role: 'editor', onError: () => {} }),
		bridge: undefined as ReturnType<typeof createPostMessageBridge> | undefined,
		requests: [] as SetContentRequest[],
		content: { content: '', revision: 0 } as ContentSnapshot,
		getSnapshot: (): ContentSnapshot | Promise<ContentSnapshot> => ({ ...value.content }),
		/** Lets a test hold the canvas while it applies a request. */
		applying: undefined as (() => Promise<void>) | undefined,
		receive: (message: unknown) => incoming.fire(message),
		panel: {
			active: true,
			onDidDispose: closed.event,
			onDidChangeViewState: viewState.event,
			webview: {
				html: '',
				options: {},
				cspSource: 'https://kaoto.test',
				asWebviewUri: (uri: vscode.Uri) => uri.with({ scheme: 'https', authority: 'kaoto.test' }),
				onDidReceiveMessage: incoming.event,
				postMessage: async (message: unknown) => {
					queueMicrotask(() => receive?.(message));
					return true;
				},
			},
		} as unknown as vscode.WebviewPanel,
		connect: async () => {
			init = deferred<void>();
			value.bus.onRequest('host:document:setContent', async (request) => {
				value.requests.push(request);
				await value.applying?.();
				// Like the real canvas, content it already holds is not applied again.
				if (request.reason !== 'init' && request.content === value.content.content) {
					return { applied: false, revision: value.content.revision };
				}
				value.content = { content: request.content, revision: request.reason === 'init' ? 0 : value.content.revision + 1 };
				if (request.reason === 'init') {
					init.resolve();
				}
				return { applied: true, revision: value.content.revision };
			});
			value.bus.onRequest('host:document:getContent', () => value.getSnapshot());
			value.bridge = createPostMessageBridge({
				bus: value.bus,
				transport: {
					send: (message) => {
						queueMicrotask(() => incoming.fire(message));
					},
					onMessage: (listener) => {
						receive = listener;
						return () => {
							receive = undefined;
						};
					},
					dispose: () => {},
				},
			});
			await value.bridge.connect();
			await value.bus.request('editor:settings:get', null);
			value.bus.emit('editor:ready', null);
			await init.promise;
			await value.flush();
		},
		/** Simulates a webview reload: a new editor boot starts a new session on the same panel. */
		reconnect: async () => {
			value.bridge?.dispose();
			value.bus.dispose();
			value.bus = createEventBus({ role: 'editor', onError: () => {} });
			await value.connect();
		},
		edit: (content: string, revision: number) => {
			value.content = { content, revision };
			value.bus.emit('editor:document:changed', value.content);
		},
		flush: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
		dispose: () => {
			closed.fire();
			value.bus.dispose();
			incoming.dispose();
			closed.dispose();
			viewState.dispose();
		},
	};
	return value;
}
function deferred<T>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}
async function read(uri: vscode.Uri) {
	return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
}
async function eventually(condition: () => boolean, describe = () => 'Document content did not synchronize'): Promise<void> {
	const deadline = Date.now() + 5_000;
	while (!condition() && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	ok(condition(), describe());
}
