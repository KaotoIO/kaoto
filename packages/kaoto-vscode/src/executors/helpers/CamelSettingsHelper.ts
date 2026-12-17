import { workspace, window, Uri, RelativePattern } from 'vscode';
import { dirname } from 'path'; // NOSONAR
import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';
import { ArgumentConflict, ArgumentConflictDetector } from '../../utils/ArgumentConflictDetector';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { RuntimeType, ExecutorType } from '../types/ExecutorTypes';
import { ExecutorConfig } from '../types/ExecutorConfig';
import {
	KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID,
	KAOTO_EXECUTOR_RUN_SOURCE_DIR_ARGUMENTS_SETTING_ID,
	KAOTO_EXECUTOR_KUBERNETES_RUN_ARGUMENTS_SETTING_ID,
	KAOTO_EXECUTOR_EXPORT_ARGUMENTS_SETTING_ID,
	KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID,
	KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID,
	KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_GLOBAL_SETTING_ID,
	KAOTO_EXECUTOR_TYPE_SETTING_ID,
	DEFAULT_CAMEL_VERSION_FALLBACK,
} from '../../constants';
import { resolvePaths } from '../../utils/Path';
import { isPlainVersion, isRedHatBuild, versionSatisfies } from '../../utils/Version';

export interface ProcessedArguments {
	args: string[];
	conflicts: ArgumentConflict[];
}

interface CatalogContext {
	camelVersion: string;
	cliVersion: string;
	camelSpringBootVersion: string;
	runtime: RuntimeType | '';
	frameworkVersion: string;
	executorType: ExecutorType | undefined;
}

/**
 * The runtime that runs Camel Main in a Camel CLI of the given version: `jbang` since Camel CLI 4.23, `camel-main`
 * before, or undefined for a version that cannot be read.
 */
function getInProcessRuntime(cliVersion: string): string | undefined {
	const isJBangRuntime = versionSatisfies(cliVersion, '>=4.23');
	if (isJBangRuntime === undefined) {
		return undefined;
	}
	return isJBangRuntime ? 'jbang' : RuntimeType.MAIN;
}

/**
 * Whether `camel run` of the Camel CLI of the given version has `--skip-plugins`, which exists since Camel 4.14, or
 * undefined for a version that cannot be read.
 */
function hasSkipPluginsOption(cliVersion: string): boolean | undefined {
	return versionSatisfies(cliVersion, '>=4.14');
}

/**
 * The Camel CLIs whose `camel run --dev` fails on Windows for Spring Boot and Quarkus: since Camel 4.21 they link the
 * exported project to the source files, and Windows does not permit that by default. Once Camel releases have the fix of
 * CAMEL-28391, exclude them here.
 */
const CAMEL_VERSIONS_WITH_BROKEN_DEV_ON_WINDOWS = '>=4.21';

/**
 * Whether `--dev` of the Camel CLI of the given version fails on Windows for Spring Boot and Quarkus, or undefined for a
 * version that cannot be read.
 */
function isDevBrokenOnWindows(cliVersion: string): boolean | undefined {
	return versionSatisfies(cliVersion, CAMEL_VERSIONS_WITH_BROKEN_DEV_ON_WINDOWS);
}

/**
 * The Camel CLIs that ask the Quarkus extension registry for a Quarkus Platform in every run, export, Kubernetes export
 * or run and dependency update, whatever the runtime, unless `--quarkus-version` is set, and fail without the registry
 * (CAMEL-23560). Since 4.24 they ask only for Quarkus (CAMEL-26673).
 */
const CAMEL_VERSIONS_ASKING_THE_QUARKUS_REGISTRY = '>=4.21 <4.24';

/** Whether the Camel CLI of the given version asks the Quarkus registry for every runtime */
function asksTheQuarkusRegistry(cliVersion: string): boolean {
	return versionSatisfies(cliVersion, CAMEL_VERSIONS_ASKING_THE_QUARKUS_REGISTRY) === true;
}

/**
 * Whether `camel run` with this `--runtime` runs Spring Boot or Quarkus. The Camel CLI ignores the case and also takes
 * the names `camel-spring-boot`, `spring` and `camel-quarkus`.
 */
function isSpringBootOrQuarkus(runtime: string): boolean {
	return /^(camel-)?(spring-boot|quarkus)$|^spring$/i.test(runtime);
}

/**
 * Helper class for processing Camel settings and arguments.
 * Catalog context is resolved once per instance via a cached promise.
 */
export class CamelSettingsHelper {
	private catalogContext: CatalogContext | undefined;
	private catalogContextPromise: Promise<CatalogContext> | undefined;

	private async ensureCatalogContext(resourceUri?: Uri): Promise<CatalogContext> {
		if (!this.catalogContextPromise) {
			this.catalogContextPromise = this.resolveCatalogContext(resourceUri);
			this.catalogContext = await this.catalogContextPromise;
		}
		return this.catalogContextPromise;
	}

	private async resolveCatalogContext(resourceUri?: Uri): Promise<CatalogContext> {
		const catalogService = KaotoCatalogService.getInstance();
		const catalog = await catalogService.getSelectedIntegrationCatalog(resourceUri);
		const executorType = workspace.getConfiguration().get<ExecutorType>(KAOTO_EXECUTOR_TYPE_SETTING_ID);

		return {
			camelVersion: catalogService.getCamelVersionForCLI(catalog, executorType) || '',
			cliVersion: catalogService.getCliVersionForJBang(catalog) || DEFAULT_CAMEL_VERSION_FALLBACK,
			camelSpringBootVersion: catalogService.getCamelSpringBootVersionForCLI(catalog) || '',
			runtime: catalogService.getRuntimeForCLI(catalog) || '',
			frameworkVersion: catalog?.frameworkVersion || '',
			executorType,
		};
	}

	async getRunArguments(filePath: string, cwd: string): Promise<ProcessedArguments> {
		await this.ensureCatalogContext(Uri.file(filePath));

		const runArgs = workspace.getConfiguration().get(KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID) as string[];
		const xslFilteredArgs = await this.handleMissingXslFiles(filePath, runArgs);
		const processedArgs = await this.handleLocalKameletDirArgument(xslFilteredArgs, cwd);

		const result = ArgumentConflictDetector.mergeArguments(['--console'], processedArgs, 'run');
		return { args: result.merged, conflicts: result.conflicts };
	}

	async getRunSourceDirArguments(cwd: string): Promise<ProcessedArguments> {
		await this.ensureCatalogContext(Uri.file(cwd));

		const runArgs = workspace.getConfiguration().get(KAOTO_EXECUTOR_RUN_SOURCE_DIR_ARGUMENTS_SETTING_ID) as string[];
		const processedArgs = await this.handleLocalKameletDirArgument(runArgs, cwd);

		const result = ArgumentConflictDetector.mergeArguments(['--console'], processedArgs, 'runSourceDir');
		return { args: result.merged, conflicts: result.conflicts };
	}

	async getExportArguments(cwd: string): Promise<ProcessedArguments> {
		await this.ensureCatalogContext(Uri.file(cwd));

		const exportArgs = workspace.getConfiguration().get(KAOTO_EXECUTOR_EXPORT_ARGUMENTS_SETTING_ID) as string[];
		const processedArgs = await this.handleLocalKameletDirArgument(exportArgs, cwd);
		return { args: processedArgs, conflicts: [] };
	}

	async getKubernetesRunArguments(cwd: string): Promise<ProcessedArguments> {
		await this.ensureCatalogContext(Uri.file(cwd));

		const kubernetesArgs = workspace.getConfiguration().get(KAOTO_EXECUTOR_KUBERNETES_RUN_ARGUMENTS_SETTING_ID) as string[];
		const result = ArgumentConflictDetector.mergeArguments([], kubernetesArgs, 'kubernetesRun');
		return { args: result.merged, conflicts: result.conflicts };
	}

	getPortArgument(port?: number, userArgs: string[] = []): { argument: string; resolvedPort: number } {
		const userDefinedPort = ArgumentConflictDetector.extractPortValue(userArgs);

		if (userDefinedPort !== undefined) {
			return { argument: '', resolvedPort: userDefinedPort };
		}

		const ctx = this.getCatalogContextSync();
		// Treat a version that cannot be read (including an empty one) as >=4.14, using --management-port
		const useManagementPort =
			ctx.runtime === RuntimeType.QUARKUS || ctx.runtime === RuntimeType.SPRING_BOOT || versionSatisfies(ctx.camelVersion, '>=4.14') !== false;
		const effectivePort = port ?? 8080;
		const argument = useManagementPort ? `--management-port=${effectivePort}` : `--port=${effectivePort}`;

		return { argument, resolvedPort: effectivePort };
	}

	/**
	 * Get Camel version argument from catalog selection.
	 * Returns empty string for Camel Launcher (version baked into JAR) and
	 * for JBang with Quarkus/Spring Boot (version passed via system properties).
	 */
	async getCamelVersionArgument(userArgs: string[] = []): Promise<string> {
		if (ArgumentConflictDetector.hasArgument(userArgs, 'camel-version')) {
			return '';
		}

		const ctx = await this.ensureCatalogContext();

		if (ctx.executorType === 'camel-launcher') {
			return '';
		}

		if (ctx.runtime === RuntimeType.QUARKUS || ctx.runtime === RuntimeType.SPRING_BOOT) {
			return '';
		}

		return ctx.camelVersion ? `--camel-version=${ctx.camelVersion}` : '';
	}

	/**
	 * The Quarkus Platform arguments. A Quarkus catalog passes its own platform: due to Camel JBang CLI bugs, it needs them
	 * as CLI arguments in addition to the system properties. Another runtime passes one when a Camel CLI of the command
	 * asks the Quarkus registry, so that the command works without access to the registry.
	 */
	async getQuarkusArguments(executor: ExecutorConfig, userArgs: string[] = [], resourceUri?: Uri): Promise<string[]> {
		const ctx = await this.ensureCatalogContext(resourceUri);

		if (ctx.runtime === RuntimeType.QUARKUS) {
			return ctx.camelVersion ? this.getQuarkusPlatformArguments(ctx.frameworkVersion, userArgs) : [];
		}

		const askingCliVersion = this.getRunCliVersions(executor, userArgs).find(asksTheQuarkusRegistry);
		const quarkusVersion = askingCliVersion && KaotoCatalogService.getInstance().getQuarkusPlatformVersionForCamel(askingCliVersion);
		return quarkusVersion ? this.getQuarkusPlatformArguments(quarkusVersion, userArgs) : [];
	}

	/**
	 * The Quarkus Platform version, unless the user passes one, and the Red Hat group id when the version that the command
	 * gets is a Red Hat build: a Red Hat group with a community version names a platform that does not exist.
	 */
	private getQuarkusPlatformArguments(quarkusVersion: string, userArgs: string[]): string[] {
		// a custom catalog can hold any text, and quoting does not keep all of it from the shell
		if (!isPlainVersion(quarkusVersion)) {
			KaotoOutputChannel.logWarning(`Passing no Quarkus Platform: "${quarkusVersion}" of the catalog is not a version`);
			return [];
		}

		const args: string[] = [];

		if (!ArgumentConflictDetector.hasArgument(userArgs, 'quarkus-version')) {
			args.push(`--quarkus-version=${quarkusVersion}`);
		}

		const passedQuarkusVersion = ArgumentConflictDetector.getArgumentValue(userArgs, 'quarkus-version') ?? quarkusVersion;
		if (isRedHatBuild(passedQuarkusVersion) && !ArgumentConflictDetector.hasArgument(userArgs, 'quarkus-group-id')) {
			args.push('--quarkus-group-id=com.redhat.quarkus.platform');
		}

		return args;
	}

	/**
	 * Get Spring Boot-related CLI arguments for JBang.
	 * Due to Camel JBang CLI bugs, these need to be provided as CLI arguments in addition to system properties.
	 */
	async getSpringBootArguments(userArgs: string[] = []): Promise<string[]> {
		const ctx = await this.ensureCatalogContext();

		if (ctx.runtime !== RuntimeType.SPRING_BOOT || !ctx.camelSpringBootVersion) {
			return [];
		}

		const args: string[] = [];

		if (!ArgumentConflictDetector.hasArgument(userArgs, 'camel-spring-boot-version')) {
			args.push(`--camel-spring-boot-version=${ctx.camelSpringBootVersion}`);
		}

		if (ctx.frameworkVersion && !ArgumentConflictDetector.hasArgument(userArgs, 'spring-boot-version')) {
			args.push(`--spring-boot-version=${ctx.frameworkVersion}`);
		}

		return args;
	}

	getRuntimeArgument(userArgs: string[] = []): string {
		if (ArgumentConflictDetector.hasArgument(userArgs, 'runtime')) {
			return '';
		}

		const ctx = this.getCatalogContextSync();
		return ctx.runtime ? `--runtime=${ctx.runtime}` : '';
	}

	/**
	 * The runtime argument of `camel run` for the given executor. A Camel Main catalog runs in the Camel CLI itself, which
	 * is the `camel-main` runtime before Camel CLI 4.23 and the `jbang` runtime since: there `--runtime=camel-main`
	 * exports a Maven project into `.camel-jbang-run/`, builds it and runs it in a JVM of its own. The runtime is passed
	 * when all the Camel CLIs that read the arguments take it, so that a runtime in the configuration of the Camel CLI
	 * (`camel config set runtime=...`) does not apply. Camel CLIs on both sides of 4.23 take no runtime in common, so
	 * then none is passed.
	 */
	getRunRuntimeArgument(executor: ExecutorConfig, userArgs: string[] = []): string {
		if (this.getCatalogContextSync().runtime !== RuntimeType.MAIN || ArgumentConflictDetector.hasArgument(userArgs, 'runtime')) {
			return this.getRuntimeArgument(userArgs);
		}

		const runtimes = new Set(this.getRunCliVersions(executor, userArgs).map(getInProcessRuntime));
		const [runtime] = runtimes;
		return runtimes.size === 1 && runtime ? `--runtime=${runtime}` : '';
	}

	/**
	 * The run arguments without the ones that would make the run fail.
	 */
	getSupportedRunArguments(executor: ExecutorConfig, userArgs: string[]): string[] {
		return this.withSupportedDev(executor, this.withSupportedSkipPlugins(executor, this.withSupportedCamelVersion(executor, userArgs)));
	}

	/**
	 * The arguments of a run, export or deploy without `--camel-version` for the Camel Launcher, which contains exactly one
	 * Camel version and fails with this option. Kaoto picks that version by the launcher of the selected catalog.
	 */
	withSupportedCamelVersion(executor: ExecutorConfig, userArgs: string[]): string[] {
		if (executor.type !== 'camel-launcher') {
			return userArgs;
		}

		const supportedArgs = ArgumentConflictDetector.removeOptionWithValue(userArgs, 'camel-version');
		if (supportedArgs.length === userArgs.length) {
			return userArgs;
		}

		KaotoOutputChannel.logWarning(
			`Ignoring --camel-version from the settings: the Camel Launcher ${executor.version} only runs its own Camel version, which comes from ` +
				`the selected runtime catalog. To use another Camel version, select another runtime catalog.`,
		);
		return supportedArgs;
	}

	/**
	 * The run arguments without `--skip-plugins` when a Camel CLI that reads them is older than Camel 4.14 and so does not
	 * have this option: JBang hands a run with `--camel-version` over to that version's Camel CLI with the same
	 * arguments, so a Camel Main 4.10 catalog would fail with an unknown option. When a version cannot be read, the
	 * arguments stay as they are.
	 */
	private withSupportedSkipPlugins(executor: ExecutorConfig, userArgs: string[]): string[] {
		if (!ArgumentConflictDetector.hasArgument(userArgs, 'skip-plugins')) {
			return userArgs;
		}

		const unsupported = this.getRunCliVersions(executor, userArgs).find((version) => hasSkipPluginsOption(version) === false);
		if (!unsupported) {
			return userArgs;
		}

		KaotoOutputChannel.logInfo(`Running without --skip-plugins: Camel ${unsupported} does not have this option (it was added in Camel 4.14).`);
		return ArgumentConflictDetector.removeArguments(userArgs, ['skip-plugins']);
	}

	/**
	 * The run arguments without `--dev` for a Spring Boot or Quarkus run on Windows whose Camel CLI fails with it. Camel
	 * Main exports no project, so it keeps `--dev`. The Camel CLI that exports the project counts: the Camel Launcher, or
	 * the one of JBang, which does not hand these runs over to the `--camel-version`. When its version cannot be read, the
	 * arguments stay as they are.
	 */
	private withSupportedDev(executor: ExecutorConfig, userArgs: string[]): string[] {
		if (process.platform !== 'win32' || !ArgumentConflictDetector.hasArgument(userArgs, 'dev')) {
			return userArgs;
		}

		const runtime = ArgumentConflictDetector.getArgumentValue(userArgs, 'runtime') ?? this.getCatalogContextSync().runtime;
		const cliVersion = executor.type === 'camel-launcher' ? executor.version : this.getCatalogContextSync().cliVersion;
		if (!isSpringBootOrQuarkus(runtime) || !isDevBrokenOnWindows(cliVersion)) {
			return userArgs;
		}

		KaotoOutputChannel.logWarning(
			`Running without --dev: on Windows, Camel ${cliVersion} fails to run ${runtime} with it, because it needs symbolic links ` +
				`(https://issues.apache.org/jira/browse/CAMEL-28391). Changes to the files are not reloaded: stop the integration and run it again to apply them.`,
		);
		return ArgumentConflictDetector.removeArguments(userArgs, ['dev']);
	}

	/**
	 * The versions of the Camel CLIs that read the arguments of `camel run`, and of the other commands that pass the
	 * `--camel-version` of the catalog: the Camel Launcher that runs the command,
	 * which comes from the catalog of the workspace and not from the one of the file or folder of the run, or the Camel
	 * CLI of JBang and, for a Camel Main catalog, the one of the `--camel-version` that it hands the run over to. Camel
	 * Quarkus and Camel Spring Boot runs are not handed over.
	 */
	private getRunCliVersions(executor: ExecutorConfig, userArgs: string[]): string[] {
		if (executor.type === 'camel-launcher') {
			return [executor.version];
		}

		const ctx = this.getCatalogContextSync();
		if (ctx.runtime === RuntimeType.QUARKUS || ctx.runtime === RuntimeType.SPRING_BOOT) {
			return [ctx.cliVersion].filter(Boolean);
		}

		const camelVersion = ArgumentConflictDetector.getArgumentValue(userArgs, 'camel-version') ?? ctx.camelVersion;
		return [ctx.cliVersion, camelVersion].filter(Boolean);
	}

	async getRedHatMavenRepositoryArgument(userArgs: string[] = []): Promise<string> {
		if (ArgumentConflictDetector.hasArgument(userArgs, 'repos')) {
			return '';
		}

		const ctx = await this.ensureCatalogContext();
		if (isRedHatBuild(ctx.camelVersion)) {
			const url = this.getRedHatMavenRepositoryUrl();
			const reposPlaceholder = this.getCamelGlobalRepos();
			return url ? `--repos=${reposPlaceholder}${url}` : '';
		}
		return '';
	}

	/**
	 * Get the Red Hat Maven repository URL. VS Code splits setting names at the dots, so a leftover
	 * `kaoto.executor.redHatMavenRepository.global` line, the old name of the global option, turns the setting of its
	 * settings file into an object: then take the URL of the most specific settings file that has one.
	 */
	private getRedHatMavenRepositoryUrl(): string | undefined {
		const configuration = workspace.getConfiguration();
		const url = configuration.get(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID);
		if (typeof url === 'string') {
			return url;
		}

		KaotoOutputChannel.logWarning(
			`Ignoring ${KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID}.global: the option is called ${KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_GLOBAL_SETTING_ID} now. ` +
				`Remove the old line from your settings: VS Code reads it as the value of ${KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID}, ` +
				`so Kaoto takes the repository from your other settings or the default.`,
		);
		const values = configuration.inspect(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID);
		return [values?.workspaceValue, values?.globalValue, values?.defaultValue].find((value): value is string => typeof value === 'string');
	}

	/**
	 * Synchronous access to already-resolved catalog context.
	 * Only safe to call after ensureCatalogContext() has been awaited
	 * (guaranteed by getRunArguments/getRunSourceDirArguments/etc. calling it first).
	 */
	private getCatalogContextSync(): CatalogContext {
		return (
			this.catalogContext ?? { camelVersion: '', cliVersion: '', camelSpringBootVersion: '', runtime: '', frameworkVersion: '', executorType: undefined }
		);
	}

	/**
	 * Show warnings for detected argument conflicts
	 */
	async showConflictWarnings(conflicts: ArgumentConflict[]): Promise<void> {
		if (conflicts.length === 0) {
			return;
		}

		const message =
			`Camel argument conflicts detected (user settings override code defaults):\n` +
			conflicts.map((c) => `  - ${c.argument}: code="${c.codeValue}" overridden by user="${c.userValue}"`).join('\n');

		KaotoOutputChannel.logWarning(message);

		const selection = await window.showInformationMessage(
			`Camel: ${conflicts.length} argument(s) overridden by user settings. Check output for details.`,
			'View Output',
		);
		if (selection === 'View Output') {
			KaotoOutputChannel.getInstance().show();
		}
	}

	/**
	 * Handle local kamelet directory argument
	 */
	private async handleLocalKameletDirArgument(runArgs: string[], cwd: string): Promise<string[]> {
		const localKameletDirIndex = runArgs.findIndex((parameter) => parameter.startsWith('--local-kamelet-dir'));

		// If already present, resolve paths
		if (localKameletDirIndex !== -1) {
			runArgs[localKameletDirIndex] = await this.resolveAlreadyExistingLocalKameletDirArgument(runArgs[localKameletDirIndex], cwd);
			return runArgs;
		}

		// Try to get from global setting
		const localKameletDirectoriesGlobalArgument = await this.resolveLocalKameletDirsFromGlobalSetting(cwd);
		if (!localKameletDirectoriesGlobalArgument) {
			return runArgs;
		}

		return [...runArgs, localKameletDirectoriesGlobalArgument];
	}

	/**
	 * Resolve existing local kamelet directory argument
	 */
	private async resolveAlreadyExistingLocalKameletDirArgument(existingKameletDirArgument: string, cwd: string): Promise<string> {
		const kameletDirPaths = existingKameletDirArgument
			.replace('--local-kamelet-dir=', '')
			.split(',')
			.map((path) => path.trim());
		const resolvedKameletDirPaths = resolvePaths(kameletDirPaths, cwd);
		return `--local-kamelet-dir=${Array.from(resolvedKameletDirPaths).join(',')}`;
	}

	/**
	 * Resolve local kamelet directories from global setting
	 */
	private async resolveLocalKameletDirsFromGlobalSetting(cwd: string): Promise<string | undefined> {
		const localKameletDirectories = workspace.getConfiguration().get(KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID) as string[];
		if (localKameletDirectories.length > 0) {
			return `--local-kamelet-dir=${Array.from(resolvePaths(localKameletDirectories, cwd)).join(',')}`;
		}
		return undefined;
	}

	/**
	 * Get Camel global repos prefix
	 */
	private getCamelGlobalRepos(): string {
		const globalRepos = workspace.getConfiguration().get(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_GLOBAL_SETTING_ID) as boolean;
		return globalRepos ? '#repos,' : '';
	}

	/**
	 * Handle missing XSL files in run arguments
	 * Mainly in ZSH shell there is problem when Camel is executed with non existing files
	 * added using '*.xsl' file pattern - it is caused by null glob option disabled by default for ZSH shell
	 */
	private async handleMissingXslFiles(filePath: string, runArgs: string[]): Promise<string[]> {
		const folderUri = Uri.file(dirname(filePath));
		const xsls = await workspace.findFiles(new RelativePattern(folderUri, '*.xsl'));
		if (xsls.length > 0) {
			return runArgs; // don't modify default run arguments which should contain *.xsl
		} else {
			return runArgs.filter((parameter) => parameter !== '*.xsl');
		}
	}
}
