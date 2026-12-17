import { assert } from 'chai';
import * as vscode from 'vscode';
import { KAOTO_EXECUTOR_TYPE_SETTING_ID } from '../../constants';
import { ensureExecutorAvailable, IExecutorHandler } from '../../executors/ExecutorInitializer';
import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';
import { CamelLauncherDownloader, LauncherNotFoundError } from '../../services/CamelLauncherDownloader';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { getTestWorkspaceFolder, preserveKaotoCatalogServiceInstance } from '../utils/TestSetup';

interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (error: Error) => void;
}

function createDeferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
}

suite('ExecutorInitializer - ensureExecutorAvailable', () => {
	const readyMessage = '$(check) Kaoto: Camel Launcher ready';
	const javaNotFoundMessage = '$(warning) Kaoto: Java not found';
	const ignoredResultLog = /newer executor initialization/;
	const restores: (() => void)[] = [];

	let context: vscode.ExtensionContext;
	let executorType: string;
	let launcherVersion: string;
	let publishedAvailability: boolean[];
	let statusBarMessages: string[];
	let warnings: string[];
	let warningAnswer: string | undefined;
	let executorTypeScopes: { globalValue?: string; workspaceValue?: string };
	let settingUpdates: [string, unknown, vscode.ConfigurationTarget | undefined][];
	let settingUpdated: Deferred<void>;
	let infoLogs: string[];
	let launcherRequested: Deferred<void>;
	let launcherDownload: Deferred<string>;

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	function createExecutorHandler(overrides: Partial<IExecutorHandler> = {}): IExecutorHandler {
		return {
			checkJbangOnPath: async () => false,
			findJavaForCamelLauncher: async () => 'java',
			checkJBangTrustedSources: async () => {},
			checkCamelJBangPlugins: async () => {},
			checkCamelLauncherPlugins: async () => {},
			setExecutorAvailable: async (available) => {
				publishedAvailability.push(available);
			},
			...overrides,
		};
	}

	/** Starts a Camel Launcher initialization and returns it once it waits for the launcher download */
	async function startInitializationUntilDownload(): Promise<{ initialization: Promise<void> }> {
		executorType = 'camel-launcher';
		const initialization = ensureExecutorAvailable(context, createExecutorHandler());
		await launcherRequested.promise;
		return { initialization };
	}

	setup(() => {
		context = { globalStorageUri: vscode.Uri.file(getTestWorkspaceFolder()) } as vscode.ExtensionContext;
		executorType = 'jbang';
		launcherVersion = '4.18.0';
		publishedAvailability = [];
		statusBarMessages = [];
		warnings = [];
		infoLogs = [];
		launcherRequested = createDeferred<void>();
		launcherDownload = createDeferred<string>();
		executorTypeScopes = {};
		settingUpdates = [];
		settingUpdated = createDeferred<void>();

		restores.push(preserveKaotoCatalogServiceInstance());
		(KaotoCatalogService as unknown as { instance: unknown }).instance = {
			getSelectedIntegrationCatalog: async () => undefined,
			getCamelVersionForCLI: () => launcherVersion,
		};

		// Changing the real setting would also start an initialization of the activated extension
		const getConfiguration = vscode.workspace.getConfiguration;
		stub(vscode.workspace, 'getConfiguration', (section?: string, scope?: vscode.ConfigurationScope) => {
			const config = getConfiguration(section, scope);
			return section === undefined
				? {
						get: (key: string, fallback: unknown) => (key === KAOTO_EXECUTOR_TYPE_SETTING_ID ? executorType : config.get(key, fallback)),
						inspect: (key: string) =>
							key === KAOTO_EXECUTOR_TYPE_SETTING_ID ? { key, defaultValue: 'camel-launcher', ...executorTypeScopes } : config.inspect(key),
						update: async (key: string, value: unknown, target?: vscode.ConfigurationTarget) => {
							settingUpdates.push([key, value, target]);
							settingUpdated.resolve();
						},
					}
				: config;
		});
		stub(CamelLauncherDownloader.prototype, 'ensureLauncher', () => {
			launcherRequested.resolve();
			return launcherDownload.promise;
		});
		stub(vscode.window, 'setStatusBarMessage', (message: string) => {
			statusBarMessages.push(message);
			return new vscode.Disposable(() => {});
		});
		warningAnswer = undefined;
		stub(vscode.window, 'showWarningMessage', async (message: string, ...items: string[]) => {
			warnings.push(message);
			return items.find((item) => item === warningAnswer);
		});
		stub(KaotoOutputChannel, 'logInfo', (message: string) => {
			infoLogs.push(message);
		});
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	test('Should publish the result of an initialization that nothing replaced', async () => {
		const { initialization } = await startInitializationUntilDownload();
		launcherDownload.resolve('camel-launcher.jar');
		await initialization;

		assert.deepEqual(publishedAvailability, [false, true]);
		assert.include(statusBarMessages, readyMessage);
		assert.isFalse(infoLogs.some((message) => ignoredResultLog.test(message)));
	});

	test('Should show the warning of a failed initialization that nothing replaced', async () => {
		const { initialization } = await startInitializationUntilDownload();
		launcherDownload.reject(new Error('download failed'));
		await initialization;

		assert.deepEqual(publishedAvailability, [false, false]);
		assert.deepEqual(warnings, ['Failed to setup executor: download failed. The actions that need it are hidden until the setup succeeds.']);
	});

	test('Should set up the executor again when the user selects Retry on the warning', async () => {
		const becameAvailable = createDeferred<void>();
		let downloads = 0;
		stub(CamelLauncherDownloader.prototype, 'ensureLauncher', async () => {
			downloads++;
			if (downloads === 1) {
				throw new Error('download failed');
			}
			return 'camel-launcher.jar';
		});
		executorType = 'camel-launcher';
		warningAnswer = 'Retry';

		await ensureExecutorAvailable(
			context,
			createExecutorHandler({
				setExecutorAvailable: async (available) => {
					publishedAvailability.push(available);
					if (available) {
						becameAvailable.resolve();
					}
				},
			}),
		);
		await becameAvailable.promise;

		assert.isTrue(publishedAvailability.at(-1));
		assert.lengthOf(warnings, 1);
	});

	suite('Catalog without a Camel Launcher', () => {
		const noLauncherWarning = 'Camel Launcher 4.10.0 is not available. Switch to JBang to run Camel with the selected catalog.';

		async function failWithoutLauncher(): Promise<void> {
			const { initialization } = await startInitializationUntilDownload();
			launcherDownload.reject(new LauncherNotFoundError('4.10.0', 'https://repo.example/camel-launcher-4.10.0.jar'));
			await initialization;
		}

		test('Should offer to switch to JBang and change nothing when the warning is closed', async () => {
			await failWithoutLauncher();

			assert.deepEqual(publishedAvailability, [false, false]);
			assert.deepEqual(warnings, [noLauncherWarning]);
			assert.isEmpty(settingUpdates);
		});

		for (const { scopes, target, where } of [
			{ scopes: {}, target: vscode.ConfigurationTarget.Global, where: 'the user settings when no scope sets it' },
			{ scopes: { globalValue: 'camel-launcher' }, target: vscode.ConfigurationTarget.Global, where: 'the user settings that set it' },
			{
				scopes: { globalValue: 'camel-launcher', workspaceValue: 'camel-launcher' },
				target: vscode.ConfigurationTarget.Workspace,
				where: 'the workspace settings that set it',
			},
		]) {
			test(`Should set the executor type to jbang in ${where} on Switch to JBang`, async () => {
				executorTypeScopes = scopes;
				warningAnswer = 'Switch to JBang';

				await failWithoutLauncher();
				await settingUpdated.promise;

				assert.deepEqual(settingUpdates, [[KAOTO_EXECUTOR_TYPE_SETTING_ID, 'jbang', target]]);
			});
		}

		test('Should show an error when the setting cannot be changed', async () => {
			const errors: string[] = [];
			const errorShown = createDeferred<void>();
			stub(vscode.window, 'showErrorMessage', async (message: string) => {
				errors.push(message);
				errorShown.resolve();
				return undefined;
			});
			const getConfiguration = vscode.workspace.getConfiguration;
			stub(vscode.workspace, 'getConfiguration', (section?: string, scope?: vscode.ConfigurationScope) => ({
				...getConfiguration(section, scope),
				update: async () => {
					throw new Error('Unable to write into user settings');
				},
			}));
			warningAnswer = 'Switch to JBang';

			await failWithoutLauncher();
			await errorShown.promise;

			assert.deepEqual(errors, ['Could not switch to JBang: Unable to write into user settings']);
		});
	});

	test('Should ignore a Camel Launcher that gets ready after a newer JBang initialization', async () => {
		const { initialization } = await startInitializationUntilDownload();
		executorType = 'jbang';
		await ensureExecutorAvailable(context, createExecutorHandler());
		const availabilityOfNewer = [...publishedAvailability];

		launcherDownload.resolve('camel-launcher.jar');
		await initialization;

		assert.isFalse(availabilityOfNewer.at(-1));
		assert.deepEqual(publishedAvailability, availabilityOfNewer);
		assert.notInclude(statusBarMessages, readyMessage);
		assert.isTrue(infoLogs.some((message) => ignoredResultLog.test(message)));
	});

	for (const { errorName, createError } of [
		{ errorName: 'Error', createError: () => new Error('download failed') },
		{ errorName: 'LauncherNotFoundError', createError: () => new LauncherNotFoundError('4.10.0', 'https://repo.example/camel-launcher-4.10.0.jar') },
	]) {
		test(`Should ignore a Camel Launcher that fails with ${errorName} after a newer JBang initialization`, async () => {
			const { initialization } = await startInitializationUntilDownload();
			executorType = 'jbang';
			await ensureExecutorAvailable(context, createExecutorHandler({ checkJbangOnPath: async () => true }));
			const availabilityOfNewer = [...publishedAvailability];

			launcherDownload.reject(createError());
			await initialization;

			assert.isTrue(availabilityOfNewer.at(-1));
			assert.deepEqual(publishedAvailability, availabilityOfNewer);
			assert.isEmpty(warnings);
			assert.isTrue(infoLogs.some((message) => ignoredResultLog.test(message)));
		});
	}

	test('Should ignore that Java is missing after a newer JBang initialization', async () => {
		const javaCheckStarted = createDeferred<void>();
		const javaCheck = createDeferred<string | undefined>();
		executorType = 'camel-launcher';
		const initialization = ensureExecutorAvailable(
			context,
			createExecutorHandler({
				findJavaForCamelLauncher: () => {
					javaCheckStarted.resolve();
					return javaCheck.promise;
				},
			}),
		);
		await javaCheckStarted.promise;
		executorType = 'jbang';
		await ensureExecutorAvailable(context, createExecutorHandler({ checkJbangOnPath: async () => true }));
		const availabilityOfNewer = [...publishedAvailability];

		javaCheck.resolve(undefined);
		await initialization;

		assert.isTrue(availabilityOfNewer.at(-1));
		assert.deepEqual(publishedAvailability, availabilityOfNewer);
		assert.notInclude(statusBarMessages, javaNotFoundMessage);
		assert.isTrue(infoLogs.some((message) => ignoredResultLog.test(message)));
	});

	for (const { platform, version, isChecked } of [
		{ platform: 'win32', version: '4.18.5', isChecked: true },
		{ platform: 'win32', version: '4.22.1.redhat-00021', isChecked: true },
		{ platform: 'win32', version: '4.23.0', isChecked: false },
		{ platform: 'linux', version: '4.18.5', isChecked: true },
		{ platform: 'linux', version: '4.23.0', isChecked: false },
		{ platform: 'darwin', version: '4.18.5', isChecked: true },
	]) {
		test(`Should ${isChecked ? '' : 'not '}check the plugins of Camel Launcher ${version} on ${platform}`, async () => {
			stub(process, 'platform', platform);
			executorType = 'camel-launcher';
			launcherVersion = version;
			launcherDownload.resolve('camel-launcher.jar');
			const checkedLaunchers: string[] = [];

			await ensureExecutorAvailable(
				context,
				createExecutorHandler({
					checkCamelLauncherPlugins: async (_javaExecutable, launcherJarPath) => {
						// The plugins are checked before the commands of the executor can run
						assert.deepEqual(publishedAvailability, [false]);
						checkedLaunchers.push(launcherJarPath);
					},
				}),
			);

			assert.deepEqual(checkedLaunchers, isChecked ? ['camel-launcher.jar'] : []);
			assert.deepEqual(publishedAvailability, [false, true]);
		});
	}

	test('Should check the plugins with the Java that the Java lookup finds', async () => {
		executorType = 'camel-launcher';
		launcherVersion = '4.18.5';
		launcherDownload.resolve('camel-launcher.jar');
		const pluginChecks: string[][] = [];

		await ensureExecutorAvailable(
			context,
			createExecutorHandler({
				findJavaForCamelLauncher: async () => '/opt/jdk 21/bin/java',
				checkCamelLauncherPlugins: async (javaExecutable, launcherJarPath) => {
					pluginChecks.push([javaExecutable, launcherJarPath]);
				},
			}),
		);

		assert.deepEqual(pluginChecks, [['/opt/jdk 21/bin/java', 'camel-launcher.jar']]);
		assert.deepEqual(publishedAvailability, [false, true]);
	});

	test('Should check the plugins again when a later selection needs another Camel Launcher', async () => {
		executorType = 'camel-launcher';
		launcherDownload.resolve('camel-launcher.jar');
		const checkedVersions: string[] = [];
		const handler = createExecutorHandler({
			checkCamelLauncherPlugins: async () => {
				checkedVersions.push(launcherVersion);
			},
		});

		for (const version of ['4.23.0', '4.18.5', '4.22.1.redhat-00021']) {
			launcherVersion = version;
			await ensureExecutorAvailable(context, handler, true);
		}

		assert.deepEqual(checkedVersions, ['4.18.5', '4.22.1.redhat-00021']);
	});

	test('Should ignore a Camel Launcher whose plugin check ends after a newer JBang initialization', async () => {
		const pluginCheckStarted = createDeferred<void>();
		const pluginCheck = createDeferred<void>();
		executorType = 'camel-launcher';
		launcherDownload.resolve('camel-launcher.jar');
		const initialization = ensureExecutorAvailable(
			context,
			createExecutorHandler({
				checkCamelLauncherPlugins: () => {
					pluginCheckStarted.resolve();
					return pluginCheck.promise;
				},
			}),
		);
		await pluginCheckStarted.promise;
		executorType = 'jbang';
		await ensureExecutorAvailable(context, createExecutorHandler());
		const availabilityOfNewer = [...publishedAvailability];

		pluginCheck.resolve();
		await initialization;

		assert.isFalse(availabilityOfNewer.at(-1));
		assert.deepEqual(publishedAvailability, availabilityOfNewer);
		assert.notInclude(statusBarMessages, readyMessage);
	});

	for (const { firstUpdate, endFirstUpdate } of [
		{ firstUpdate: 'ends', endFirstUpdate: (update: Deferred<void>) => update.resolve() },
		{ firstUpdate: 'fails', endFirstUpdate: (update: Deferred<void>) => update.reject(new Error('plugin update failed')) },
	]) {
		test(`Should update the plugins of a Camel Launcher only after the overlapping plugin update of JBang ${firstUpdate}`, async () => {
			launcherDownload.resolve('camel-launcher.jar');
			const events: string[] = [];
			const jbangUpdateStarted = createDeferred<void>();
			const jbangUpdate = createDeferred<void>();
			const handler = createExecutorHandler({
				checkJbangOnPath: async () => true,
				checkCamelJBangPlugins: () => {
					events.push('JBang update started');
					jbangUpdateStarted.resolve();
					return jbangUpdate.promise;
				},
				checkCamelLauncherPlugins: async () => {
					events.push('Camel Launcher update started');
				},
			});

			const jbangInitialization = ensureExecutorAvailable(context, handler);
			await jbangUpdateStarted.promise;
			executorType = 'camel-launcher';
			const launcherInitialization = ensureExecutorAvailable(context, handler, true);
			// All other steps are resolved promises, so the launcher initialization gets to its plugin update before this
			await new Promise((resolve) => setImmediate(resolve));
			events.push('JBang update ended');
			endFirstUpdate(jbangUpdate);
			await Promise.all([jbangInitialization, launcherInitialization]);

			assert.deepEqual(events, ['JBang update started', 'JBang update ended', 'Camel Launcher update started']);
			assert.deepEqual(publishedAvailability, [false, false, true]);
			assert.isEmpty(warnings);
		});
	}

	test('Should tell the JBang check that a newer initialization replaced it', async () => {
		const jbangCheckStarted = createDeferred<void>();
		const jbangCheck = createDeferred<boolean>();
		let isLatestInitialization: (() => boolean) | undefined;
		executorType = 'jbang';
		const initialization = ensureExecutorAvailable(
			context,
			createExecutorHandler({
				checkJbangOnPath: (isLatest) => {
					isLatestInitialization = isLatest;
					jbangCheckStarted.resolve();
					return jbangCheck.promise;
				},
			}),
		);
		await jbangCheckStarted.promise;
		assert.isTrue(isLatestInitialization?.());

		await ensureExecutorAvailable(context, createExecutorHandler({ checkJbangOnPath: async () => true }));
		assert.isFalse(isLatestInitialization?.());

		jbangCheck.resolve(false);
		await initialization;
	});

	test('Should tell the Java check that a newer initialization replaced it', async () => {
		const javaCheckStarted = createDeferred<void>();
		const javaCheck = createDeferred<string | undefined>();
		let isLatestInitialization: (() => boolean) | undefined;
		executorType = 'camel-launcher';
		const initialization = ensureExecutorAvailable(
			context,
			createExecutorHandler({
				findJavaForCamelLauncher: (isLatest) => {
					isLatestInitialization = isLatest;
					javaCheckStarted.resolve();
					return javaCheck.promise;
				},
			}),
		);
		await javaCheckStarted.promise;
		assert.isTrue(isLatestInitialization?.());

		executorType = 'jbang';
		await ensureExecutorAvailable(context, createExecutorHandler({ checkJbangOnPath: async () => true }));
		assert.isFalse(isLatestInitialization?.());

		javaCheck.resolve(undefined);
		await initialization;
	});
});
