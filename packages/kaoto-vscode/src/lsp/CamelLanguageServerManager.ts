/**
 * Copyright 2025 Red Hat, Inc. and/or its affiliates.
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
import * as vscode from 'vscode';
import * as fs from 'fs'; // NOSONAR
import { DidChangeConfigurationNotification, Executable, LanguageClient, LanguageClientOptions, State } from 'vscode-languageclient/node';
import { KAOTO_LSP_SERVER_JAR_SETTING_ID } from '../constants';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { JavaLookup, JavaVersionChecker } from '../utils/JavaVersionChecker';
import { CAMEL_LSP_DOCUMENT_SELECTORS } from './CamelLspDocumentFilter';
import { CamelLspServerDownloader } from './CamelLspServerDownloader';
import { CamelLspSettings } from './CamelLspSettings';
import { DownloadProgress } from '../utils/Download';

const LANGUAGE_CLIENT_ID = 'LANGUAGE_ID_APACHE_CAMEL_KAOTO';
// also the name of the client's output channel, listed next to the 'Kaoto' channel
const LANGUAGE_CLIENT_NAME = 'Kaoto - Camel Language Server';

const INSTALL_JDK_ACTION = 'Install JDK';
const INSTALL_JDK_URL = 'https://adoptium.net/installation/';
const SHOW_OUTPUT_ACTION = 'Show Output';

type StatusBarState = 'starting' | 'running' | 'error';

/**
 * Manages the lifecycle of the Camel Language Server: Java detection, JAR resolution
 * (the JAR set in the settings, or the release, downloaded when needed),
 * and starting/stopping the underlying `LanguageClient`.
 */
export class CamelLanguageServerManager {
	static readonly REQUIRED_JAVA_VERSION = 17;

	private languageClient: LanguageClient | undefined;
	/** The latest settings, which the client also gives to a server that it restarts. */
	private settings: CamelLspSettings | undefined;
	/** The settings that the server got, as JSON. */
	private sentSettings: string | undefined;
	/** The number of the latest updateSettings() call: the settings of an older call, read later, are older and dropped. */
	private settingsUpdate = 0;
	private outputChannel: vscode.LogOutputChannel | undefined;
	private starting: Promise<void> | undefined;
	private startAbort: AbortController | undefined;
	private readonly statusBarItem: vscode.StatusBarItem;
	/** The state of the server that the status bar item tells, none while the server is stopped. */
	private statusBarState: StatusBarState | undefined;
	/** Whether the active tab is a file that the server serves: the status bar item shows only there. */
	private statusBarVisible = false;
	/**
	 * Whether the server failed: its latest start failed, or its client gave up restarting it. A start that is tried again
	 * keeps it until it succeeds.
	 */
	private hasServerFailed = false;
	private readonly retryRequested = new vscode.EventEmitter<void>();
	/**
	 * The problems already told in a notification. A start that failed is tried again for each opened file:
	 * the log and the status bar item tell each failure, a notification only the first one.
	 */
	private readonly notifiedProblems = new Set<string>();

	/** Fires when the user asks to retry a failed download of the server. */
	readonly onDidRequestRetry = this.retryRequested.event;

	constructor(
		private readonly context: vscode.ExtensionContext,
		// read at each start and by updateSettings(), so that the server follows the catalog selected in Kaoto
		private readonly readSettings: () => Promise<CamelLspSettings>,
		// the release pinned in the camelLanguageServer group of the extension's package.json
		private readonly downloader = new CamelLspServerDownloader(context.globalStorageUri.fsPath, context.extension.packageJSON.camelLanguageServer),
	) {
		this.statusBarItem = vscode.window.createStatusBarItem('camelLanguageServer', vscode.StatusBarAlignment.Right, Number.MIN_VALUE);
		this.statusBarItem.name = 'Camel Language Server';
		context.subscriptions.push(this.retryRequested, this.statusBarItem);
	}

	/**
	 * Start the Camel Language Server. A call while a start is in progress joins it.
	 */
	start(): Promise<void> {
		this.starting ??= this.startOnce().finally(() => {
			this.starting = undefined;
		});
		return this.starting;
	}

	private async startOnce(): Promise<void> {
		// a client that restarts its server is not running, and needs no second server
		const state = this.languageClient?.state;
		if (state === State.Running || state === State.Starting) {
			return;
		}
		// stop() aborts the start, so that a stopped server is neither downloaded nor started
		const abort = new AbortController();
		this.startAbort = abort;
		try {
			// a client whose restart failed does not start again: a new client replaces it
			await this.disposeClient();
			await this.startClient(abort.signal);
		} catch (error) {
			// a start that throws failed too, instead of showing a server that starts for good
			if (!abort.signal.aborted) {
				this.setServerState('error');
			}
			throw error;
		} finally {
			this.startAbort = undefined;
		}
	}

	private async startClient(signal: AbortSignal): Promise<void> {
		this.setServerState('starting');

		const java = await JavaVersionChecker.findJava(CamelLanguageServerManager.REQUIRED_JAVA_VERSION);
		if (signal.aborted) {
			return;
		}
		if (java.status !== 'found') {
			this.showJavaWarning(java);
			return;
		}

		const jarPath = await this.resolveJarPath(signal);
		if (signal.aborted) {
			return;
		}
		if (!jarPath) {
			this.setServerState('error');
			return;
		}

		KaotoOutputChannel.logInfo(`Starting Camel Language Server with Java ${java.version} at ${java.executable}`);
		KaotoOutputChannel.logInfo(`Camel LSP server JAR: ${jarPath} (${this.getJarFileSize(jarPath)})`);

		const serverOptions: Executable = {
			command: java.executable,
			args: ['-jar', jarPath],
		};

		// read after the download, so that a catalog selected meanwhile is the one the server starts with
		const settings = await this.readSettingsOrBundledCatalog();
		if (signal.aborted) {
			return;
		}
		KaotoOutputChannel.logInfo(`Camel Language Server settings: ${JSON.stringify(settings.camel)}`);
		this.settings = settings;

		const clientOptions: LanguageClientOptions = {
			documentSelector: CAMEL_LSP_DOCUMENT_SELECTORS,
			outputChannel: this.getOutputChannel(),
			// no configuration section is synchronized: the server gets only these settings, the camel.* ones of VS Code
			// belong to the Camel extension. Read at each initialize, also when the client restarts a server that stopped.
			initializationOptions: () => {
				this.sentSettings = JSON.stringify(this.settings);
				return this.settings;
			},
		};

		const client = this.createLanguageClient(serverOptions, clientOptions);
		client.onDidChangeState((event) => this.followClientState(client, event.newState));
		this.languageClient = client;

		try {
			await this.languageClient.start();
		} catch (error) {
			await this.disposeClient();
			if (!signal.aborted) {
				this.setServerState('error');
				KaotoOutputChannel.logError('Failed to start Camel Language Server', error);
			}
			return;
		}
		if (signal.aborted) {
			await this.disposeClient();
			return;
		}
		this.setServerState('running');
		this.notifiedProblems.clear();
		this.logServerInfo();
		KaotoOutputChannel.logInfo('Camel Language Server started successfully.');
	}

	/**
	 * Follows the current client after its start: it restarts a server that stops, and gives up after a few stops in a
	 * row, or when a restart fails. A client that is dropped is not followed any more.
	 */
	private followClientState(client: LanguageClient, state: State): void {
		if (client !== this.languageClient) {
			return;
		}
		if (state === State.Running) {
			this.setServerState('running');
			// settings changed while the client restarted a server that stopped are sent once it runs again
			void this.sendSettings(client);
		} else if (state === State.Stopped || state === State.StartFailed) {
			// a client that restarts its server stops and starts it in the same run: one that is still stopped gave up
			setTimeout(() => {
				if (client === this.languageClient && client.state === state) {
					this.setServerState('error');
				}
			}, 0);
		}
	}

	/**
	 * Stop the Camel Language Server, and cancel its start when it is still starting.
	 */
	async stop(): Promise<void> {
		this.startAbort?.abort();
		// the start sees the abort and disposes what it created
		await this.starting?.catch(() => undefined);
		await this.disposeClient();
		this.statusBarState = undefined;
		this.renderStatusBar();
	}

	/**
	 * Shows the status bar item of a server that is not stopped, or hides it: it belongs to the files that the server serves.
	 */
	setStatusBarVisible(visible: boolean): void {
		if (visible !== this.statusBarVisible) {
			this.statusBarVisible = visible;
			this.renderStatusBar();
		}
	}

	/**
	 * Reads the settings, once a start in progress is done, and sends them to the running server when they changed.
	 * A server that is not running gets them when it starts, also when its client restarts it.
	 * When calls overlap, the settings of the latest call win, also when an older call ends its read later.
	 */
	async updateSettings(): Promise<void> {
		const update = ++this.settingsUpdate;
		await this.starting?.catch(() => undefined);
		const client = this.languageClient;
		if (!client) {
			return;
		}
		try {
			const settings = await this.readSettings();
			// a client created meanwhile read them at its start, and a later call read them after the changes that it follows
			if (client === this.languageClient && update === this.settingsUpdate) {
				this.settings = settings;
				await this.sendSettings(client);
			}
		} catch (error) {
			KaotoOutputChannel.logError('Could not send the settings to the Camel Language Server', error);
		}
	}

	/**
	 * Sends the latest settings to the server when it runs and did not get them yet.
	 */
	private async sendSettings(client: LanguageClient): Promise<void> {
		const json = JSON.stringify(this.settings);
		if (!client.isRunning() || json === this.sentSettings) {
			return;
		}
		this.sentSettings = json;
		try {
			await client.sendNotification(DidChangeConfigurationNotification.type, { settings: this.settings });
			KaotoOutputChannel.logInfo(`Camel Language Server settings changed: ${JSON.stringify(this.settings?.camel)}`);
		} catch (error) {
			KaotoOutputChannel.logError('Could not send the settings to the Camel Language Server', error);
		}
	}

	/**
	 * @returns the settings, or none when they cannot be read, so that the server still starts, with the catalog it bundles
	 */
	private async readSettingsOrBundledCatalog(): Promise<CamelLspSettings> {
		try {
			return await this.readSettings();
		} catch (error) {
			KaotoOutputChannel.logError('Could not read the settings of the Camel Language Server, it uses the catalog it bundles', error);
			return { camel: {} };
		}
	}

	/**
	 * Stops the client when it runs, and drops it. A client whose start failed cannot be stopped.
	 */
	private async disposeClient(): Promise<void> {
		const client = this.languageClient;
		this.languageClient = undefined;
		this.sentSettings = undefined;
		if (client?.state === State.Starting) {
			// the client restarts the server that stopped: a client that starts cannot be stopped, and the server that it
			// starts would run on with no client left to stop it. start() joins the restart in progress.
			await client.start().catch(() => undefined);
		}
		if (client?.isRunning()) {
			try {
				await client.stop();
				KaotoOutputChannel.logInfo('Camel Language Server stopped.');
			} catch (error) {
				KaotoOutputChannel.logError('Error stopping Camel Language Server', error);
			}
		}
	}

	/**
	 * Creates the client of the server; tests replace it with a client that starts no process.
	 */
	protected createLanguageClient(serverOptions: Executable, clientOptions: LanguageClientOptions): LanguageClient {
		return new LanguageClient(LANGUAGE_CLIENT_ID, LANGUAGE_CLIENT_NAME, serverOptions, clientOptions);
	}

	/**
	 * One output channel for all the clients of the session: the log of a failed start stays, and a restart adds no channel.
	 */
	private getOutputChannel(): vscode.LogOutputChannel {
		if (!this.outputChannel) {
			this.outputChannel = vscode.window.createOutputChannel(LANGUAGE_CLIENT_NAME, { log: true });
			this.context.subscriptions.push(this.outputChannel);
		}
		return this.outputChannel;
	}

	/**
	 * Check if the language client is running.
	 */
	isRunning(): boolean {
		return this.languageClient?.isRunning() ?? false;
	}

	/**
	 * @returns whether the server failed: its latest start failed, for lack of Java or of a JAR, or because the server did
	 * not start, or the server stopped and its client gave up restarting it. A start that is tried again keeps the failure
	 * until it succeeds.
	 */
	hasFailed(): boolean {
		return this.hasServerFailed;
	}

	/**
	 * Forgets that the server failed, before a change of a setting starts it again: the YAML extension, which checks the
	 * Camel routes again at a change of a setting, then leaves them to the server, unless the new start fails too.
	 */
	clearFailure(): void {
		this.hasServerFailed = false;
	}

	/**
	 * @param signal cancels the download of the release, without reporting it
	 * @returns the JAR set in the settings, or the release, downloaded first when needed;
	 * undefined, after reporting the problem, when there is no JAR to run
	 */
	async resolveJarPath(signal?: AbortSignal): Promise<string | undefined> {
		// a null in settings.json, like an empty string, sets no JAR
		const configuredValue = vscode.workspace.getConfiguration().get<unknown>(KAOTO_LSP_SERVER_JAR_SETTING_ID);
		const configuredJar = typeof configuredValue === 'string' ? configuredValue.trim() : '';
		if (configuredJar) {
			if (fs.existsSync(configuredJar)) {
				return configuredJar;
			}
			const msg = `The Camel Language Server JAR set in ${KAOTO_LSP_SERVER_JAR_SETTING_ID} does not exist: ${configuredJar}`;
			KaotoOutputChannel.logError(msg);
			if (this.isFirstNotification(msg)) {
				void vscode.window.showErrorMessage(msg);
			}
			return undefined;
		}

		try {
			return await this.downloadServerJar(signal);
		} catch (error) {
			if (!signal?.aborted) {
				this.showDownloadError(`Camel Language Server ${this.downloader.getVersion()}`, error);
			}
			return undefined;
		}
	}

	private async downloadServerJar(signal?: AbortSignal): Promise<string> {
		if (this.downloader.isDownloaded()) {
			return this.downloader.ensureServerJar();
		}
		return this.downloadWithProgress(this.downloader.getVersion(), this.downloader.getDownloadUrl(), (onProgress) =>
			this.downloader.ensureServerJar(onProgress, signal),
		);
	}

	/**
	 * Downloads a JAR of the server with a progress notification.
	 * @param label the version of the server, in the log and the notification
	 */
	private downloadWithProgress(label: string, url: string, download: (onProgress: DownloadProgress) => Promise<string>): Thenable<string> {
		KaotoOutputChannel.logInfo(`Downloading Camel Language Server ${label} from ${url}`);
		return vscode.window.withProgress(
			{ location: vscode.ProgressLocation.Notification, title: `Downloading Camel Language Server ${label}` },
			(progress) => {
				let reportedPercent = 0;
				return download((receivedBytes, totalBytes) => {
					const percent = totalBytes ? Math.floor((receivedBytes / totalBytes) * 100) : 0;
					if (percent > reportedPercent) {
						progress.report({ increment: percent - reportedPercent, message: `${percent}%` });
						reportedPercent = percent;
					}
				});
			},
		);
	}

	private showDownloadError(subject: string, error: unknown): void {
		const msg = `Could not download ${subject}: ${reasonOf(error)}`;
		KaotoOutputChannel.logError(msg);
		if (!this.isFirstNotification(msg)) {
			return;
		}
		void vscode.window.showErrorMessage(msg, 'Retry').then((selection) => {
			if (selection === 'Retry') {
				// a retry that the user asked for tells its failure again
				this.notifiedProblems.delete(msg);
				this.retryRequested.fire();
			}
		});
	}

	/**
	 * @returns whether the problem was not told in a notification yet, since the last successful start
	 */
	private isFirstNotification(problem: string): boolean {
		if (this.notifiedProblems.has(problem)) {
			return false;
		}
		this.notifiedProblems.add(problem);
		return true;
	}

	/**
	 * Records the state of the server, which its status bar item shows. A start in progress keeps the failure of the one
	 * before, so that the Camel routes stay with the YAML extension until a start succeeds.
	 */
	private setServerState(state: StatusBarState): void {
		if (state !== 'starting') {
			this.hasServerFailed = state === 'error';
		}
		this.updateStatusBar(state);
	}

	private updateStatusBar(state: StatusBarState): void {
		switch (state) {
			case 'starting':
				this.statusBarItem.text = '$(sync~spin) Camel LS';
				this.statusBarItem.tooltip = 'Camel Language Server is starting...';
				break;
			case 'running':
				this.statusBarItem.text = '$(check) Camel LS';
				this.statusBarItem.tooltip = 'Camel Language Server is running';
				break;
			case 'error':
				this.statusBarItem.text = '$(warning) Camel LS';
				this.statusBarItem.tooltip = 'Camel Language Server failed to start';
				break;
		}
		this.statusBarState = state;
		this.renderStatusBar();
	}

	private renderStatusBar(): void {
		if (this.statusBarState && this.statusBarVisible) {
			this.statusBarItem.show();
		} else {
			this.statusBarItem.hide();
		}
	}

	private logServerInfo(): void {
		if (!this.languageClient) {
			return;
		}
		const serverInfo = this.languageClient.initializeResult?.serverInfo;
		if (serverInfo) {
			const version = serverInfo.version ? ` v${serverInfo.version}` : '';
			KaotoOutputChannel.logInfo(`Camel Language Server info: ${serverInfo.name}${version}`);
		}
	}

	private getJarFileSize(jarPath: string): string {
		try {
			const stats = fs.statSync(jarPath);
			const sizeMB = (stats.size / (1024 * 1024)).toFixed(1);
			return `${sizeMB} MB`;
		} catch {
			return 'unknown size';
		}
	}

	private showJavaWarning(java: Exclude<JavaLookup, { status: 'found' }>): void {
		const required = CamelLanguageServerManager.REQUIRED_JAVA_VERSION;
		const installHint = 'Please install a JDK and set JAVA_HOME, or add java to your PATH.';
		let msg: string;
		let action: string;
		switch (java.status) {
			case 'notFound':
				msg = `Java ${required}+ is required for Camel Language Server features (completion, hover, validation). ${installHint}`;
				action = INSTALL_JDK_ACTION;
				break;
			case 'tooOld':
				msg = `Java ${required}+ is required for Camel Language Server, but found Java ${java.version} at ${java.executable}. ${installHint}`;
				action = INSTALL_JDK_ACTION;
				break;
			case 'notRunnable':
				// JavaVersionChecker.findJava() logged the error
				msg = `Could not run Java at ${java.executable} for Camel Language Server. See the Kaoto output for the error.`;
				action = SHOW_OUTPUT_ACTION;
				break;
		}
		KaotoOutputChannel.logWarning(msg);
		if (this.isFirstNotification(msg)) {
			void vscode.window.showWarningMessage(msg, action).then((selection) => {
				if (selection === INSTALL_JDK_ACTION) {
					void vscode.env.openExternal(vscode.Uri.parse(INSTALL_JDK_URL));
				} else if (selection === SHOW_OUTPUT_ACTION) {
					KaotoOutputChannel.getInstance().show();
				}
			});
		}
		this.setServerState('error');
	}
}

function reasonOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
