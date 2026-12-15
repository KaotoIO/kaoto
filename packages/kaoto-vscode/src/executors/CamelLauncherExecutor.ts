import { execSync } from 'child_process'; // NOSONAR
import { existsSync } from 'fs'; // NOSONAR
import { Uri } from 'vscode';
import { BaseExecutor } from './BaseExecutor';
import { CamelCommandBuilder, CommandBuilderConfig } from './builders/CamelCommandBuilder';
import { getRuntimeSystemProperties } from './helpers/RuntimeSystemProperties';
import { CamelLauncherExecutorConfig } from './types/ExecutorConfig';
import { CommandContext } from './types/ExecutorTypes';
import { KaotoCatalogService } from '../services/KaotoCatalogService';

export class CamelLauncherExecutor extends BaseExecutor {
	private static readonly JAVA_EXECUTABLE = 'java';
	private readonly jarPath: string;

	constructor(config: CamelLauncherExecutorConfig, jarPath: string) {
		super(config, {
			executable: CamelLauncherExecutor.JAVA_EXECUTABLE,
			prefixArgs: ['-jar', CamelCommandBuilder.strongQuote(jarPath)],
		});
		this.jarPath = jarPath;
	}

	/**
	 * Passes the Quarkus platform and Spring Boot versions of the selected catalog as system properties, before `-jar`,
	 * as JBang does. Without them a Red Hat Quarkus catalog resolves a Red Hat platform BOM with a community version.
	 */
	protected override async buildCommandBuilderConfig(context?: CommandContext): Promise<CommandBuilderConfig> {
		const catalogService = KaotoCatalogService.getInstance();
		const resourceUri = context?.cwd ? Uri.file(context.cwd) : undefined;
		const catalog = await catalogService.getSelectedIntegrationCatalog(resourceUri);

		return {
			executable: CamelLauncherExecutor.JAVA_EXECUTABLE,
			prefixArgs: [...getRuntimeSystemProperties(catalogService, catalog), '-jar', CamelCommandBuilder.strongQuote(this.jarPath)],
		};
	}

	getJarPath(): string {
		return this.jarPath;
	}

	async isAvailable(): Promise<boolean> {
		if (!existsSync(this.jarPath)) {
			return false;
		}
		try {
			execSync('java -version', { stdio: 'pipe' });
			return true;
		} catch {
			return false;
		}
	}
}
