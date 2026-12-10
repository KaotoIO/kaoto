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

import {
	BridgeError,
	createEventBus,
	createPostMessageBridge,
	type BridgeConnection,
	type ContentSnapshot,
	type IEventBus,
	type JsonValue,
	type KaotoRequests,
	type KaotoResponses,
	type SettingsSnapshot,
	type Unsubscribe,
} from '@kaoto/kaoto/host-bridge';
import type { FileTypes } from '@kaoto/kaoto/models';
import { fillDevWebviewHtml, fillWebviewHtml } from '@kaoto/kaoto/webview-html';
import * as vscode from 'vscode';
import { COMMAND_TESTS_GET_REPORT, KAOTO_EDITOR_VIEW_TYPE } from '../constants';
import { KaotoHostServices } from '../services/KaotoHostServices';
import { TestReportEvents } from '../services/TestReportEvents';
import { resolveColorScheme } from '../utils/Vscode';
import type { SuggestionRequestContext } from '../services/SuggestionRegistry';
import { KaotoOutputChannel } from './KaotoOutputChannel';

export type KaotoHostServicesFactory = (documentUri: vscode.Uri) => KaotoHostServices;

export interface KaotoEditorProviderTimeouts {
	/** Deadline for the canvas to answer a save snapshot, kept well below the VS Code save participant timeout (1.5s). */
	saveSnapshotMs: number;
	/** Deadline for the canvas to apply a non-initial host update, so an unresponsive canvas cannot stall the queue. */
	hostUpdateMs: number;
}
const DEFAULT_TIMEOUTS: KaotoEditorProviderTimeouts = { saveSnapshotMs: 1000, hostUpdateMs: 5000 };

interface DocumentState {
	document: vscode.TextDocument;
	content: string;
	revision: number;
	sourceVersion: number;
	appliedSourceVersion: number;
	mirroredContent?: string;
	readonly: boolean;
	disposed: boolean;
	closing?: Promise<void>;
	panelDisposal?: vscode.Disposable;
	services: KaotoHostServices;
	queue: Promise<unknown>;
	session?: EditorSession;
	diagnostics: Set<string>;
}
interface EditorSession {
	panel: vscode.WebviewPanel;
	bus: IEventBus;
	bridge: BridgeConnection;
	epoch: number;
	wireId?: string;
	stopped: boolean;
	initialized: boolean;
	initializing: boolean;
	settingsVersion: number;
	settingsQueue: Promise<unknown>;
	whenReady: ReturnType<typeof readiness>;
	dispose(): void;
}

/** Shares the native text document with the source editor; owns per-panel bridge connections. */
export class KaotoEditorProvider implements vscode.CustomTextEditorProvider, vscode.Disposable {
	private readonly documents = new Map<string, DocumentState>();
	private readonly diagnostics = vscode.languages.createDiagnosticCollection('kaoto');
	private readonly listeners: vscode.Disposable[];
	private active?: DocumentState;
	private disposed = false;

	private readonly timeouts: KaotoEditorProviderTimeouts;

	constructor(
		private readonly context: Pick<vscode.ExtensionContext, 'extensionUri'>,
		private readonly factory: KaotoHostServicesFactory = (documentUri) => new KaotoHostServices(documentUri),
		timeouts: Partial<KaotoEditorProviderTimeouts> = {},
	) {
		this.timeouts = { ...DEFAULT_TIMEOUTS, ...timeouts };
		this.listeners = [
			vscode.workspace.onDidChangeTextDocument((event) => {
				const state = this.documents.get(event.document.uri.toString());
				if (!state || !event.contentChanges.length) {
					return;
				}
				const content = event.document.getText();
				if (event.reason === undefined && content === state.mirroredContent) {
					return;
				}
				const version = ++state.sourceVersion;
				void this.enqueue(state, async () => {
					// Latest wins: while the canvas applies one edit, the keystrokes after it collapse into the newest one.
					if (version !== state.sourceVersion) {
						return;
					}
					const session = this.session(state);
					const epoch = session.epoch;
					await session.whenReady.promise;
					this.requireSession(state, session, epoch);
					const result = await session.bus.request(
						'host:document:setContent',
						{
							reason: 'hostUpdate',
							fileUri: state.document.uri.toString(),
							content,
						},
						{ timeoutMs: this.timeouts.hostUpdateMs },
					);
					this.requireSession(state, session, epoch);
					if (result.applied) {
						state.content = content;
						state.revision = result.revision;
					}
					// `applied: false` means the canvas already holds this content, so it is in sync either way.
					state.appliedSourceVersion = version;
				}).catch(report);
			}),
			vscode.workspace.onWillSaveTextDocument((event) => {
				const state = this.documents.get(event.document.uri.toString());
				if (state?.session?.initialized) {
					event.waitUntil(this.prepareSave(state));
				}
			}),
			vscode.workspace.onDidChangeConfiguration((event) => {
				if (event.affectsConfiguration('kaoto')) {
					this.pushSettings();
				}
			}),
			// The settings resolve the Auto color scheme against the VS Code theme
			vscode.window.onDidChangeActiveColorTheme(() => {
				this.pushSettings();
			}),
		];
	}

	get activeDocumentUri(): vscode.Uri | undefined {
		return this.active?.document.uri;
	}

	async applyHistory(command: 'undo' | 'redo'): Promise<void> {
		if (this.active) {
			await this.applyDocumentHistory(this.active, command, this.active.revision);
		}
	}

	private async applyDocumentHistory(state: DocumentState, command: 'undo' | 'redo', revision: number): Promise<null> {
		const session = this.session(state);
		const epoch = session.epoch;
		await this.enqueue(state, async () => {
			this.requireSession(state, session, epoch);
			const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
			const activeUri = input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText ? input.uri.toString() : undefined;
			// Native undo/redo targets the active editor, not a URI argument. Never redirect focus to a background document.
			if (!session.initialized || state.readonly || activeUri !== state.document.uri.toString()) {
				throw new BridgeError('NOT_READY', 'Focus this document before using Undo or Redo');
			}
			if (revision !== state.revision || this.normalizedContent(state) !== state.document.getText()) {
				throw new BridgeError('NOT_READY', 'The document changed; wait for synchronization before using Undo or Redo');
			}
			await vscode.commands.executeCommand(command);
		});
		// Content events produced by the native command queue the authoritative snapshot for the canvas.
		await state.queue;
		return null;
	}

	async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel, token: vscode.CancellationToken): Promise<void> {
		await this.documents.get(document.uri.toString())?.closing;
		checkCancellation(token);
		if (this.disposed) {
			throw new BridgeError('DISPOSED', 'The editor provider has been disposed');
		}
		if (this.documents.has(document.uri.toString())) {
			throw new BridgeError('NOT_READY', 'A graphical editor is already open for this document');
		}
		const state: DocumentState = {
			document,
			content: document.getText(),
			revision: 0,
			sourceVersion: 0,
			appliedSourceVersion: 0,
			readonly: vscode.workspace.fs.isWritableFileSystem(document.uri.scheme) === false,
			disposed: false,
			services: this.factory(document.uri),
			queue: Promise.resolve(),
			diagnostics: new Set(),
		};
		this.documents.set(document.uri.toString(), state);
		const listeners: (vscode.Disposable | Unsubscribe)[] = [];
		const session = {
			panel,
			epoch: 0,
			stopped: false,
			initialized: false,
			initializing: false,
			settingsVersion: -1,
			settingsQueue: Promise.resolve(),
			whenReady: readiness(),
		} as EditorSession;
		state.session = session;
		session.bus = createEventBus({
			role: 'host',
			onError: (error) => {
				report(error);
				// Invalid or retired frames are dropped by the bridge; they do not close it.
				if (!(error instanceof BridgeError && error.code === 'INVALID_MESSAGE')) {
					session.dispose();
				}
			},
		});
		session.bridge = createPostMessageBridge({
			bus: session.bus,
			// Loading the webview can be slow (remote hosts, a cold disk, the first Vite compile). The editor times out
			// and offers Retry, so the host waits for as long as the panel lives and accepts a late or repeated hello.
			handshakeTimeoutMs: null,
			transport: {
				send: async (message) => {
					// Only validated outgoing welcome messages identify a new editor session.
					if (message.kind === 'welcome' && session.wireId !== message.sessionId) {
						if (session.wireId) {
							session.whenReady.reject(new BridgeError('DISPOSED', 'The editor started a new session'));
							session.whenReady = readiness();
							session.epoch++;
						}
						session.wireId = message.sessionId;
						session.initialized = false;
						session.initializing = false;
						state.revision = 0;
					}
					if (!(await panel.webview.postMessage(message))) {
						throw new BridgeError('IO_ERROR', 'The editor rejected message delivery');
					}
				},
				onMessage: (handler) => {
					const subscription = panel.webview.onDidReceiveMessage(handler);
					return () => subscription.dispose();
				},
				dispose: () => {},
			},
		});
		session.dispose = () => {
			if (session.stopped) {
				return;
			}
			session.stopped = true;
			session.initialized = false;
			session.whenReady.reject(new BridgeError('DISPOSED', 'The editor was closed'));
			listeners.splice(0).forEach((listener) => (typeof listener === 'function' ? listener() : listener.dispose()));
			session.bridge.dispose();
			session.bus.dispose();
			if (this.active === state) {
				this.active = undefined;
			}
		};
		// Panel lifetime outlives a failed bridge session. Flush accepted text edits before releasing it.
		state.panelDisposal = panel.onDidDispose(() => {
			session.dispose();
			state.closing = state.queue.then(() => this.disposeDocument(state));
		});
		listeners.push(
			panel.onDidChangeViewState(() => {
				if (panel.active) {
					this.active = state;
				} else if (this.active === state) {
					this.active = undefined;
				}
			}),
		);
		if (panel.active) {
			this.active = state;
		}
		this.bindServices(state, session, listeners);
		listeners.push(
			session.bus.on('editor:ready', () => {
				void this.initialize(state, session).catch(report);
			}),
			session.bus.on('editor:document:changed', (snapshot) => {
				if (session.initialized) {
					this.changed(state, snapshot);
				}
			}),
			session.bus.on('editor:step:updated', ({ action, stepType, stepName }) => {
				void state.services.onStepUpdated(action, stepType, stepName).catch(report);
			}),
			session.bus.on('editor:notification:raised', ({ message, type }) => {
				let show = vscode.window.showInformationMessage;
				if (type === 'error') {
					show = vscode.window.showErrorMessage;
				} else if (type === 'warning') {
					show = vscode.window.showWarningMessage;
				}
				void show(message);
			}),
			TestReportEvents.instance.onTestRunStarted((testFilePaths) => {
				if (!session.stopped && isTestRunOfDocument(testFilePaths, document)) {
					session.bus.emit('host:testRun:started', null);
				}
			}),
			TestReportEvents.instance.onTestReportReady((testFilePaths) => {
				if (!session.stopped && isTestRunOfDocument(testFilePaths, document)) {
					session.bus.emit('host:testReport:ready', null);
				}
			}),
			session.bus.on('editor:validation:updated', ({ path, notifications }) => {
				let uri = document.uri;
				if (path) {
					uri = /^[a-z][a-z\d+.-]*:/i.test(path) ? vscode.Uri.parse(path) : vscode.Uri.joinPath(document.uri, '..', path);
				}
				state.diagnostics.add(uri.toString());
				this.diagnostics.set(
					uri,
					notifications.map(({ message, severity, range }) => {
						let diagnosticSeverity = vscode.DiagnosticSeverity.Information;
						if (severity === 'error') {
							diagnosticSeverity = vscode.DiagnosticSeverity.Error;
						} else if (severity === 'warning') {
							diagnosticSeverity = vscode.DiagnosticSeverity.Warning;
						}
						return new vscode.Diagnostic(
							range
								? new vscode.Range(range.start.line, range.start.character, range.end.line, range.end.character)
								: new vscode.Range(0, 0, 0, 0),
							message,
							diagnosticSeverity,
						);
					}),
				);
			}),
		);
		panel.webview.options = {
			enableScripts: true,
			// Only the bundled editor loads by URI: Vite emits lazy chunks and fonts beneath the webview directory.
			// Workspace files reach the editor through editor:resource:* requests, so the workspace stays out of reach.
			localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist')],
		};
		try {
			const html = await this.html(document.uri, panel.webview);
			checkCancellation(token);
			panel.webview.html = html;
		} catch (error) {
			this.disposeDocument(state);
			throw error;
		}
		void session.bridge.connect().catch(report);
	}

	private async prepareSave(state: DocumentState): Promise<void> {
		const cancellation = new vscode.CancellationTokenSource();
		const timer = setTimeout(() => cancellation.cancel(), this.timeouts.saveSnapshotMs);
		let pendingWrite: Promise<void> | undefined;
		try {
			await Promise.race([
				this.enqueue(state, async () => {
					if (cancellation.token.isCancellationRequested) {
						return;
					}
					// If a native source update is pending or failed to apply, native text is authoritative.
					if (state.appliedSourceVersion !== state.sourceVersion) {
						return;
					}
					const version = state.sourceVersion;
					try {
						await this.snapshot(state, cancellation.token);
					} catch (error) {
						// An unresponsive or cancelled canvas must not fail the save: keep the current native text.
						if (error instanceof BridgeError && (error.code === 'TIMEOUT' || error.code === 'CANCELLED')) {
							return;
						}
						throw error;
					}
					// A source edit that arrived during the snapshot must not be overwritten.
					if (version === state.sourceVersion) {
						pendingWrite = this.updateSource(state);
						await pendingWrite;
					}
				}),
				new Promise<void>((resolve) => {
					cancellation.token.onCancellationRequested(() => resolve());
				}),
			]);
			// The deadline cannot stop a source write that already started. Wait for it so the save includes it.
			await pendingWrite;
		} catch (error) {
			if (!(error instanceof BridgeError && (error.code === 'TIMEOUT' || error.code === 'CANCELLED'))) {
				throw error;
			}
		} finally {
			clearTimeout(timer);
			cancellation.dispose();
		}
	}

	private async initialize(state: DocumentState, session: EditorSession): Promise<void> {
		if (session.initializing || session.initialized || session.stopped) {
			return;
		}
		session.initializing = true;
		const epoch = session.epoch;
		/**
		 * The text document is authoritative for a new session. A source edit queued for a previous session is dropped
		 * when that session ends, so `state.content` can be older than the document.
		 */
		state.content = state.document.getText();
		const version = state.sourceVersion;
		try {
			const result = await session.bus.request('host:document:setContent', {
				reason: 'init',
				fileUri: state.document.uri.toString(),
				content: state.content,
				readonly: state.readonly,
			});
			this.requireSession(state, session, epoch);
			state.revision = result.revision;
			state.appliedSourceVersion = version;
			session.initialized = true;
			session.whenReady.resolve();
		} catch (error) {
			if (session.epoch === epoch) {
				session.whenReady.reject(error);
			}
			throw error;
		}
	}

	private changed(state: DocumentState, snapshot: ContentSnapshot): void {
		if (state.disposed || snapshot.revision <= state.revision) {
			return;
		}
		state.content = snapshot.content;
		state.revision = snapshot.revision;
		this.syncSource(state);
	}
	private syncSource(state: DocumentState): void {
		const version = state.sourceVersion;
		void this.enqueue(state, async () => {
			// A newer source edit already queued its own update to the canvas. If that update did not reach the canvas,
			// the native text stays authoritative: the canvas content is stale.
			if (version === state.sourceVersion && state.appliedSourceVersion === version) {
				await this.updateSource(state);
			}
		}).catch(report);
	}
	private async updateSource(state: DocumentState): Promise<void> {
		const source = state.document;
		if (source.isClosed || state.readonly) {
			return;
		}
		const previous = source.getText();
		const content = this.normalizedContent(state);
		if (previous === content) {
			return;
		}
		// Preserve the cursor and selections outside the actual changed text.
		let start = 0;
		while (start < previous.length && start < content.length && previous[start] === content[start]) {
			start++;
		}
		let oldEnd = previous.length;
		let newEnd = content.length;
		while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === content[newEnd - 1]) {
			oldEnd--;
			newEnd--;
		}
		const edit = new vscode.WorkspaceEdit();
		edit.replace(source.uri, new vscode.Range(source.positionAt(start), source.positionAt(oldEnd)), content.slice(start, newEnd));
		state.mirroredContent = content;
		try {
			if (!(await vscode.workspace.applyEdit(edit))) {
				throw new BridgeError('IO_ERROR', 'Could not synchronize the source editor');
			}
		} finally {
			state.mirroredContent = undefined;
		}
	}
	private normalizedContent(state: DocumentState): string {
		return state.content.replace(/\r\n|\r|\n/g, state.document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n');
	}
	private async snapshot(state: DocumentState, token: vscode.CancellationToken) {
		checkCancellation(token);
		const session = this.session(state);
		const epoch = session.epoch;
		await session.whenReady.promise;
		this.requireSession(state, session, epoch);
		const snapshot = await this.request(session.bus, 'host:document:getContent', null, token, this.timeouts.saveSnapshotMs);
		this.requireSession(state, session, epoch);
		if (snapshot.revision >= state.revision) {
			state.content = snapshot.content;
			state.revision = snapshot.revision;
		}
		return { session, epoch, snapshot };
	}
	private async request<R extends keyof KaotoRequests>(
		bus: IEventBus,
		name: R,
		payload: KaotoRequests[R],
		token: vscode.CancellationToken,
		timeoutMs: number,
	): Promise<KaotoResponses[R]> {
		checkCancellation(token);
		const abort = new AbortController();
		const subscription = token.onCancellationRequested(() => abort.abort());
		try {
			const response = await bus.request(name, payload, { signal: abort.signal, timeoutMs });
			checkCancellation(token);
			return response;
		} finally {
			subscription.dispose();
		}
	}
	private enqueue<T>(state: DocumentState, operation: () => Promise<T>): Promise<T> {
		const result = state.queue.then(() => {
			if (state.disposed) {
				throw new BridgeError('DISPOSED', 'The document has been disposed');
			}
			return operation();
		});
		state.queue = result.catch(() => {});
		return result;
	}
	private session(state: DocumentState): EditorSession {
		if (!state.session || state.session.stopped) {
			throw new BridgeError('NOT_READY', 'The editor is not connected');
		}
		return state.session;
	}
	private requireSession(state: DocumentState, session: EditorSession, epoch: number): void {
		if (state.disposed || state.session !== session || session.stopped || session.epoch !== epoch) {
			throw new BridgeError('DISPOSED', 'The editor session changed');
		}
	}

	private bindServices(state: DocumentState, session: EditorSession, listeners: (vscode.Disposable | Unsubscribe)[]): void {
		const host = session.bus;
		const services = state.services;
		const on = <R extends keyof KaotoRequests>(name: R, handler: (payload: KaotoRequests[R]) => Promise<KaotoResponses[R]>) => {
			listeners.push(
				host.onRequest(name, async (payload, { signal }) => {
					if (signal.aborted) {
						throw new BridgeError('CANCELLED', 'The request was cancelled');
					}
					try {
						const response = await handler(payload);
						if (signal.aborted) {
							throw new BridgeError('CANCELLED', 'The request was cancelled');
						}
						return response;
					} catch (error) {
						if (error instanceof BridgeError) {
							throw error;
						}
						throw new BridgeError('IO_ERROR', error instanceof Error ? error.message : 'Host operation failed');
					}
				}),
			);
		};
		on('editor:settings:get', () => this.settings(state, session));
		on('editor:undoRedo:apply', ({ command, revision }) => this.applyDocumentHistory(state, command, revision));
		on('editor:metadata:get', async ({ key }) => ({ value: (await services.getMetadata<JsonValue>(key)) ?? null }));
		on('editor:metadata:set', async ({ key, value }) => {
			await services.setMetadata(key, value);
			return null;
		});
		on('editor:resource:getContent', async ({ path }) => ({ content: (await services.getResourceContent(path)) ?? null }));
		on('editor:resource:save', async ({ path, content }) => {
			await services.saveResourceContent(path, content);
			return null;
		});
		on('editor:resource:exists', async ({ path }) => ({ exists: await services.isResourceExist(path) }));
		on('editor:resource:delete', async ({ path }) => ({ success: await services.deleteResource(path) }));
		on('editor:resource:getByType', async ({ fileType }) => ({ resources: await services.getResourcesContentByType(fileType as FileTypes) }));
		on('editor:file:pick', async ({ include, exclude, options }) => ({
			selection: (await services.askUserForFileSelection(include, exclude, options ? { ...options } : undefined)) ?? null,
		}));
		on('editor:suggestions:get', async ({ topic, word, context }) => ({
			suggestions: await services.getSuggestions(topic, word, context as SuggestionRequestContext),
		}));
		on('editor:maven:getRuntimeInfo', async () => ({ runtimeInfo: (await services.getRuntimeInfoFromMavenContext()) ?? null }));
		on('editor:testReport:get', async () => {
			const report = await vscode.commands.executeCommand(COMMAND_TESTS_GET_REPORT, state.document.uri.fsPath);
			return { report: report ?? null } as { report: JsonValue | null };
		});
	}
	private async settings(state: DocumentState, session: EditorSession): Promise<SettingsSnapshot> {
		const result = session.settingsQueue.then(async () => {
			const settings = await state.services.getVSCodeKaotoSettings();
			return {
				settings: { ...settings, catalogUrl: settings.catalogUrl || `${this.resourcesPrefix(session.panel.webview)}/camel-catalog/index.json` },
				settingsVersion: ++session.settingsVersion,
			};
		});
		session.settingsQueue = result.catch(() => {});
		return result;
	}
	private pushSettings(): void {
		for (const state of this.documents.values()) {
			const session = state.session;
			if (!session || session.stopped || !session.wireId) {
				continue;
			}
			const epoch = session.epoch;
			void this.settings(state, session)
				.then((snapshot) => {
					if (!session.stopped && session.epoch === epoch) {
						session.bus.emit('host:settings:updated', snapshot);
					}
				})
				.catch(report);
		}
	}
	private resourcesPrefix(webview: vscode.Webview): string {
		return webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist/webview/editors/kaoto')).toString();
	}
	private hostShimUri(webview: vscode.Webview): string {
		return webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist/webview/kaoto-host-shim.js')).toString();
	}
	private async html(uri: vscode.Uri, webview: vscode.Webview): Promise<string> {
		const filename = uri.path.slice(uri.path.lastIndexOf('/') + 1);
		const extension = filename.slice(filename.indexOf('.') + 1);
		const devUrl = viteDevUrl();
		const colorScheme = resolveColorScheme();

		if (devUrl) {
			const origin = new URL(devUrl).origin;
			const response = await fetch(`${origin}/webview.html`);
			if (!response.ok) {
				throw new Error(`Could not load Vite webview HTML: ${response.status} ${response.statusText}`);
			}
			const csp = `default-src 'none'; script-src ${webview.cspSource} ${origin} 'unsafe-inline' 'unsafe-eval'; style-src ${webview.cspSource} ${origin} 'unsafe-inline'; img-src ${webview.cspSource} ${origin} data: blob: https:; font-src ${webview.cspSource} ${origin} data:; connect-src ${webview.cspSource} ${origin} ws: wss: https: http: data: blob:; worker-src ${webview.cspSource} blob:;`;
			return fillDevWebviewHtml(await response.text(), origin, { csp, colorScheme, fileExtension: extension, hostShim: this.hostShimUri(webview) });
		}

		const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
		const script = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist/webview/KaotoEditor.js')).toString();
		const stylesheet = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist/webview/KaotoEditor.css')).toString();
		const template = new TextDecoder().decode(
			// The same page the Vite dev server serves, copied next to the bundle by webpack
			await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.context.extensionUri, 'dist/webview/kaoto-editor.html')),
		);
		// connect-src allows http(s) because the editor fetches user-configured remote resources: a custom Camel
		// catalog URL, the Apicurio registry and OpenAPI documents to import. Styles stay 'unsafe-inline' because the UI libraries inject them.
		const csp = `default-src 'none'; script-src ${webview.cspSource} 'nonce-${nonce}' 'unsafe-eval'; style-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data: blob: https:; font-src ${webview.cspSource} data:; connect-src ${webview.cspSource} https: http: data: blob:; worker-src ${webview.cspSource} blob:;`;
		return fillWebviewHtml(template, {
			csp,
			colorScheme,
			nonce,
			fileExtension: extension,
			resourcesPathPrefix: this.resourcesPrefix(webview),
			hostShim: this.hostShimUri(webview),
			stylesheet,
			script,
		});
	}
	private disposeDocument(state: DocumentState): void {
		if (state.disposed) {
			return;
		}
		state.disposed = true;
		state.panelDisposal?.dispose();
		state.session?.dispose();
		state.services.dispose();
		state.diagnostics.forEach((uri) => this.diagnostics.delete(vscode.Uri.parse(uri)));
		this.documents.delete(state.document.uri.toString());
	}
	dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		this.listeners.forEach((listener) => listener.dispose());
		this.documents.forEach((state) => this.disposeDocument(state));
		this.diagnostics.dispose();
	}
}

export function registerKaotoEditorProvider(context: vscode.ExtensionContext, factory?: KaotoHostServicesFactory): KaotoEditorProvider {
	const provider = new KaotoEditorProvider(context, factory);
	context.subscriptions.push(
		provider,
		vscode.window.registerCustomEditorProvider(KAOTO_EDITOR_VIEW_TYPE, provider, {
			webviewOptions: { retainContextWhenHidden: true },
			supportsMultipleEditorsPerDocument: false,
		}),
	);
	return provider;
}
/** Test runs are reported by file system path, so only a document on disk can be part of one. */
function isTestRunOfDocument(testFilePaths: string[], document: vscode.TextDocument): boolean {
	return document.uri.scheme === 'file' && testFilePaths.includes(document.uri.fsPath);
}
function checkCancellation(token: vscode.CancellationToken): void {
	if (token.isCancellationRequested) {
		throw new BridgeError('CANCELLED', 'The operation was cancelled');
	}
}
function readiness() {
	let resolve!: () => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	void promise.catch(() => {});
	return { promise, resolve, reject };
}
function report(error: unknown): void {
	// Closing or reloading the editor rejects the operations still in flight; that is expected, not a failure.
	if (error instanceof BridgeError && error.code === 'DISPOSED') {
		return;
	}
	KaotoOutputChannel.logError('Kaoto editor operation failed', error);
}
function viteDevUrl(): string | undefined {
	return typeof process === 'undefined' ? undefined : process.env['KAOTO_DEV_URL'];
}
