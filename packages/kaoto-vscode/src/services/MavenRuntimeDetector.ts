import { execFileSync, execSync } from 'child_process'; // NOSONAR
import { satisfies } from 'compare-versions';
import { RuntimeMavenInformation } from '@kaoto/kaoto';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { KaotoCatalogService } from './KaotoCatalogService';
import { CamelExecutorFactory } from '../executors/CamelExecutorFactory';
import { CamelLauncherExecutor } from '../executors/CamelLauncherExecutor';
import { findFolderOfPomXml } from '../utils/Path';
import { normalizeVersionForSemver } from '../utils/Version';
import { DEFAULT_CAMEL_VERSION_FALLBACK } from '../constants';

/**
 * Utility for detecting Maven runtime information from pom.xml
 */
export class MavenRuntimeDetector {
	/**
	 * Get runtime information from Maven context using the configured executor
	 * This uses the Camel CLI to detect existing Maven project configuration
	 */
	public static async getRuntimeInfoFromMavenContext(integrationFilePath: string): Promise<RuntimeMavenInformation | undefined> {
		const folderOfPomXml = findFolderOfPomXml(integrationFilePath);
		if (folderOfPomXml === undefined) {
			return undefined;
		}

		try {
			// Get executor configuration to build the correct command
			const executor = await CamelExecutorFactory.createExecutor();
			const config = executor.getConfig();

			// Get Camel version from catalog service - use selected catalog
			const catalogService = KaotoCatalogService.getInstance();
			const catalog = await catalogService.getSelectedIntegrationCatalog();
			const camelVersion = catalogService.getCamelVersionForCLI(catalog, config.type) || DEFAULT_CAMEL_VERSION_FALLBACK;

			// Ensure minimum version 4.13 for dependency runtime --json support
			const camelVersionToUse = satisfies(normalizeVersionForSemver(camelVersion), '>=4.13') ? camelVersion : '4.13.0';

			let response: string;
			if (config.type === 'jbang') {
				// JBang is a script (jbang.cmd on Windows), so it needs a shell
				// Use double quotes for -D: single quotes are literal in cmd.exe on Windows
				const fullCommand = `jbang "-Dcamel.jbang.version=${camelVersionToUse}" camel@apache/camel dependency runtime --json pom.xml`;
				response = execSync(fullCommand, { stdio: 'pipe', cwd: folderOfPomXml }).toString();
			} else {
				// Java runs without a shell, which could change its path, such as one with a $ in it
				const launcherExecutor = executor as CamelLauncherExecutor;
				const args = ['-jar', launcherExecutor.getJarPath(), 'dependency', 'runtime', '--json', 'pom.xml'];
				response = execFileSync(launcherExecutor.getJavaExecutable(), args, { stdio: 'pipe', cwd: folderOfPomXml }).toString();
			}

			return JSON.parse(response) as RuntimeMavenInformation;
		} catch (ex) {
			KaotoOutputChannel.logError('Error while trying to retrieve the runtime information from Maven context', ex);
			return undefined;
		}
	}
}
