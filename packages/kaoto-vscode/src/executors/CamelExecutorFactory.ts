import * as vscode from 'vscode';
import { ICamelExecutor } from './ICamelExecutor';
import { JBangExecutor } from './JBangExecutor';
import { CamelLauncherExecutor } from './CamelLauncherExecutor';
import { CamelLauncherDownloader } from '../services/CamelLauncherDownloader';
import { AnyExecutorConfig, CamelLauncherExecutorConfig } from './types/ExecutorConfig';
import { CamelCommand, ExecutorType } from './types/ExecutorTypes';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { KaotoCatalogService } from '../services/KaotoCatalogService';
import {
	DEFAULT_CAMEL_VERSION_FALLBACK,
	DEFAULT_EXECUTOR_TYPE,
	KAOTO_EXECUTOR_TYPE_SETTING_ID,
	MIN_CAMEL_VERSION_FOR_INFRA,
	MIN_CAMEL_VERSION_FOR_TEST,
} from '../constants';
import { getLauncherVersionAtLeast, isRedHatBuild, versionSatisfies } from '../utils/Version';
import { findCamelLauncherJava } from './helpers/CamelLauncherJava';

/**
 * Factory for creating executor instances
 * Type-safe and extensible
 */
export class CamelExecutorFactory {
	private static executorInstance: ICamelExecutor | undefined;
	private static currentConfig: AnyExecutorConfig | undefined;
	private static downloader: CamelLauncherDownloader;
	private static extensionContext: vscode.ExtensionContext | undefined;

	/**
	 * Initialize the factory with extension context
	 * Should be called during extension activation
	 */
	static initialize(context: vscode.ExtensionContext): void {
		this.extensionContext = context;
	}

	/**
	 * Create executor based on configuration
	 * When a newer call starts a creation or the cache is reset while this one is created, the executor is returned to
	 * this caller but not cached.
	 */
	static async createExecutor(command?: CamelCommand): Promise<ICamelExecutor> {
		const config = await this.loadConfiguration(command);

		// Reset cache if configuration changed
		if (this.hasConfigChanged(config)) {
			this.resetExecutor();
		}

		// Return cached instance, read before the wait: another command can replace or reset the cache meanwhile
		const cachedExecutor = this.executorInstance;
		if (cachedExecutor) {
			if (config.type === 'camel-launcher') {
				// marks its launcher as used for the cleanups, and downloads it again if a cleanup removed it
				await this.downloader.ensureLauncher(config.version);
			}
			return cachedExecutor;
		}

		// Create new executor
		this.currentConfig = config;
		const executor = await this.createExecutorForType(config);

		// Every call loads its own config object, so an equal type and version from a newer call still counts as newer
		if (this.currentConfig !== config) {
			KaotoOutputChannel.logInfo(
				`Executor ${config.type} (version: ${config.version}) used for this command only: the executor cache changed while it was created`,
			);
			return executor;
		}

		this.executorInstance = executor;
		KaotoOutputChannel.logInfo(`Executor initialized: ${config.type} (version: ${config.version})`);

		return executor;
	}

	/**
	 * Load configuration from VS Code settings
	 * Version is determined from catalog selection
	 */
	private static async loadConfiguration(command?: CamelCommand): Promise<AnyExecutorConfig> {
		const vscodeConfig = vscode.workspace.getConfiguration();
		const executorType = vscodeConfig.get<ExecutorType>(KAOTO_EXECUTOR_TYPE_SETTING_ID, DEFAULT_EXECUTOR_TYPE);

		// Get version from catalog service - use selected catalog, not default
		const catalogService = KaotoCatalogService.getInstance();
		const catalog = await catalogService.getSelectedIntegrationCatalog();
		const rawVersion = catalogService.getCamelVersionForCLI(catalog, executorType) || DEFAULT_CAMEL_VERSION_FALLBACK;

		switch (executorType) {
			case 'jbang':
				return {
					type: 'jbang',
					version: rawVersion,
				};

			case 'camel-launcher':
				return {
					type: 'camel-launcher',
					version: this.getLauncherVersionForCommand(rawVersion, command),
				};

			default:
				throw new Error(`Unknown executor type: ${executorType}`);
		}
	}

	/**
	 * The Camel Launcher version to run the command with: the version of the catalog, raised for the commands that older
	 * launchers cannot run. The `infra` commands of the Red Hat catalogs also get a community launcher: a Red Hat launcher
	 * loads the camel-test-infra artifacts of its own Red Hat build, which Red Hat does not publish, so it starts no service.
	 * Such an `infra` launcher is the one of the `test` commands of the catalogs before 4.23, so that it needs no download of
	 * its own when tests run too.
	 */
	private static getLauncherVersionForCommand(catalogVersion: string, command?: CamelCommand): string {
		if (command === 'test') {
			return getLauncherVersionAtLeast(catalogVersion, MIN_CAMEL_VERSION_FOR_TEST);
		}
		if (command === 'infra' && (isRedHatBuild(catalogVersion) || versionSatisfies(catalogVersion, `>=${MIN_CAMEL_VERSION_FOR_INFRA}`) !== true)) {
			return MIN_CAMEL_VERSION_FOR_TEST;
		}
		return catalogVersion;
	}

	/**
	 * Create executor for specific type
	 */
	private static async createExecutorForType(config: AnyExecutorConfig): Promise<ICamelExecutor> {
		switch (config.type) {
			case 'jbang':
				return new JBangExecutor(config);

			case 'camel-launcher':
				return await this.createCamelLauncherExecutor(config);

			default: {
				const exhaustiveCheck: never = config;
				throw new Error(`Unknown executor type: ${(exhaustiveCheck as AnyExecutorConfig).type}`);
			}
		}
	}

	/**
	 * Create Camel Launcher executor, downloading the JAR if needed
	 */
	private static async createCamelLauncherExecutor(config: CamelLauncherExecutorConfig): Promise<ICamelExecutor> {
		if (!this.downloader) {
			this.downloader = new CamelLauncherDownloader(this.extensionContext);
		}

		const jarPath = await this.downloader.ensureLauncher(config.version);
		const javaExecutable = (await findCamelLauncherJava()) ?? 'java';
		const executor = new CamelLauncherExecutor(config, jarPath, javaExecutable);
		const javaHomeForTasks = executor.findJavaHomeForTasks();
		const javaHomeLogSuffix = javaHomeForTasks ? `, with JAVA_HOME ${javaHomeForTasks} for its tasks` : '';
		KaotoOutputChannel.logInfo(`Using Camel Launcher ${config.version}: ${jarPath}, on ${javaExecutable}${javaHomeLogSuffix}`);

		return executor;
	}

	/**
	 * Check if configuration changed
	 */
	private static hasConfigChanged(newConfig: AnyExecutorConfig): boolean {
		if (!this.currentConfig) {
			return true;
		}

		return this.currentConfig.type !== newConfig.type || this.currentConfig.version !== newConfig.version;
	}

	/**
	 * Reset cached executor
	 */
	static resetExecutor(): void {
		this.executorInstance = undefined;
		this.currentConfig = undefined;
	}
}
