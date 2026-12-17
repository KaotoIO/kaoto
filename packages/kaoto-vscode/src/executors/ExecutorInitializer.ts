import * as vscode from 'vscode';
import { CamelExecutorFactory } from './CamelExecutorFactory';
import { CamelLauncherDownloader } from '../services/CamelLauncherDownloader';
import { KaotoCatalogService } from '../services/KaotoCatalogService';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { DEFAULT_CAMEL_VERSION_FALLBACK, DEFAULT_EXECUTOR_TYPE, KAOTO_EXECUTOR_TYPE_SETTING_ID } from '../constants';
import { isKubernetesPluginRegisteredByLauncher } from '../utils/Version';

export interface IExecutorHandler {
	/**
	 * @param isLatestInitialization - Whether the initialization that asked is still the latest one; read after the
	 * missing-tool prompt closes, and when it returns false the check shows no further warning
	 */
	checkJbangOnPath(isLatestInitialization: () => boolean): Promise<boolean>;
	/**
	 * Finds the Java to run the Camel Launcher on, and asks the user to install Java when there is none.
	 * @param isLatestInitialization - Whether the initialization that asked is still the latest one; read after the
	 * missing-tool prompt closes, and when it returns false the check shows no further warning
	 * @returns the java executable, or undefined when there is no Java
	 */
	findJavaForCamelLauncher(isLatestInitialization: () => boolean): Promise<string | undefined>;
	checkJBangTrustedSources(): Promise<void>;
	checkCamelJBangPlugins(): Promise<void>;
	checkCamelLauncherPlugins(javaExecutable: string, launcherJarPath: string): Promise<void>;
	setExecutorAvailable(available: boolean): Promise<void>;
}

/** Number of the latest ensureExecutorAvailable call, so that an older call knows that a newer one replaced it */
let latestInitialization = 0;

/** Settles when the plugin updates requested so far have ended */
let pendingPluginUpdates: Promise<void> = Promise.resolve();

/** Shows the message and sets the availability, unless a newer initialization replaced the one that calls it */
type PublishResult = (available: boolean, showMessage: () => void) => Promise<void>;

/**
 * Ensure executor is available and configured.
 * Handles both JBang and Camel Launcher setup with status bar feedback.
 * Calls can overlap, as a settings change or a catalog selection does not stop a running one: only the latest call
 * publishes its result.
 * @param context - Extension context
 * @param contextHandler - Executor handler providing tool checks and availability control
 * @param forceReinitialize - Force re-initialization even if executor is already available
 */
export async function ensureExecutorAvailable(
	context: vscode.ExtensionContext,
	contextHandler: IExecutorHandler,
	forceReinitialize: boolean = false,
): Promise<void> {
	const initialization = ++latestInitialization;
	const isLatestInitialization = () => initialization === latestInitialization;
	const publishResult: PublishResult = async (available, showMessage) => {
		if (!isLatestInitialization()) {
			KaotoOutputChannel.logInfo(`A newer executor initialization replaced this one, its result (available: ${available}) is ignored`);
			return;
		}
		showMessage();
		await contextHandler.setExecutorAvailable(available);
	};

	await contextHandler.setExecutorAvailable(false);

	try {
		if (forceReinitialize) {
			CamelExecutorFactory.resetExecutor();
			KaotoOutputChannel.logInfo('Executor cache reset for re-initialization');
		}

		const config = vscode.workspace.getConfiguration();
		const executorType = config.get<string>(KAOTO_EXECUTOR_TYPE_SETTING_ID, DEFAULT_EXECUTOR_TYPE);

		if (executorType === 'jbang') {
			await setUpJBang(contextHandler, publishResult, isLatestInitialization);
		} else if (executorType === 'camel-launcher') {
			await setUpCamelLauncher(context, contextHandler, publishResult, isLatestInitialization);
		}
	} catch (error) {
		const isLauncherNotFound = error instanceof Error && error.name === 'LauncherNotFoundError';
		const errorMessage = error instanceof Error ? error.message : String(error);

		if (isLauncherNotFound) {
			KaotoOutputChannel.logWarning(errorMessage);
			await publishResult(false, () => vscode.window.showWarningMessage(errorMessage));
		} else {
			KaotoOutputChannel.logError('Failed to setup executor', error);
			await publishResult(false, () => offerRetry(errorMessage, () => ensureExecutorAvailable(context, contextHandler, true)));
		}
	}
}

/** Warns that the setup failed, for example without a network connection, and sets the executor up again on Retry */
async function offerRetry(errorMessage: string, setUpAgain: () => Promise<void>): Promise<void> {
	const selection = await vscode.window.showWarningMessage(
		`Failed to setup executor: ${errorMessage}. The actions that need it are hidden until the setup succeeds.`,
		'Retry',
	);
	if (selection === 'Retry') {
		await setUpAgain();
	}
}

/**
 * Runs the plugin updates of overlapping initializations one after the other: JBang and all launchers read and rewrite
 * the same ~/.camel-jbang-plugins.json, so two updates at the same time can lose a plugin. A failed update does not stop
 * the next one.
 */
function runPluginUpdateInTurn(updatePlugins: () => Promise<void>): Promise<void> {
	const pluginUpdate = pendingPluginUpdates.then(updatePlugins);
	pendingPluginUpdates = pluginUpdate.catch(() => {});
	return pluginUpdate;
}

async function setUpJBang(contextHandler: IExecutorHandler, publishResult: PublishResult, isLatestInitialization: () => boolean): Promise<void> {
	KaotoOutputChannel.logInfo('Checking JBang availability...');

	const resolvedJbang = await contextHandler.checkJbangOnPath(isLatestInitialization);

	if (!resolvedJbang) {
		KaotoOutputChannel.logWarning('JBang not found on PATH');
		await publishResult(false, () => vscode.window.setStatusBarMessage('$(warning) Kaoto: JBang not found', 5000));
		return;
	}

	await contextHandler.checkJBangTrustedSources();
	await runPluginUpdateInTurn(() => contextHandler.checkCamelJBangPlugins());

	KaotoOutputChannel.logInfo('JBang is ready');
	await publishResult(true, () => vscode.window.setStatusBarMessage('$(check) Kaoto: JBang ready', 3000));
}

async function setUpCamelLauncher(
	context: vscode.ExtensionContext,
	contextHandler: IExecutorHandler,
	publishResult: PublishResult,
	isLatestInitialization: () => boolean,
): Promise<void> {
	KaotoOutputChannel.logInfo('Checking Java availability...');

	const javaExecutable = await contextHandler.findJavaForCamelLauncher(isLatestInitialization);

	if (!javaExecutable) {
		KaotoOutputChannel.logWarning('Java not found on PATH');
		await publishResult(false, () => vscode.window.setStatusBarMessage('$(warning) Kaoto: Java not found', 5000));
		return;
	}

	const catalogService = KaotoCatalogService.getInstance();
	const catalog = await catalogService.getSelectedIntegrationCatalog();
	const version = catalogService.getCamelVersionForCLI(catalog, 'camel-launcher') || DEFAULT_CAMEL_VERSION_FALLBACK;
	const downloader = new CamelLauncherDownloader(context);

	const statusBarMessage = vscode.window.setStatusBarMessage(`Kaoto: Preparing Camel Launcher ${version}...`);
	try {
		const launcherPath = await downloader.ensureLauncher(version);
		// Skipped when it is not needed, because the check starts the launcher
		if (!isKubernetesPluginRegisteredByLauncher(version)) {
			await runPluginUpdateInTurn(() => contextHandler.checkCamelLauncherPlugins(javaExecutable, launcherPath));
		}
		KaotoOutputChannel.logInfo(`Camel Launcher ${version} ready at: ${launcherPath}`);
		await publishResult(true, () => vscode.window.setStatusBarMessage('$(check) Kaoto: Camel Launcher ready', 3000));
	} finally {
		statusBarMessage.dispose();
	}
}
