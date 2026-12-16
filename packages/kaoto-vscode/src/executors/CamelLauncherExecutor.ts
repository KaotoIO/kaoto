import { execFileSync } from 'child_process'; // NOSONAR
import { existsSync } from 'fs'; // NOSONAR
import { Uri } from 'vscode';
import { BaseExecutor } from './BaseExecutor';
import { CamelCommandBuilder, CommandBuilderConfig } from './builders/CamelCommandBuilder';
import { getRuntimeSystemProperties } from './helpers/RuntimeSystemProperties';
import { CamelLauncherExecutorConfig } from './types/ExecutorConfig';
import { CommandContext } from './types/ExecutorTypes';
import { KaotoCatalogService } from '../services/KaotoCatalogService';

export class CamelLauncherExecutor extends BaseExecutor {
	private readonly jarPath: string;
	private readonly javaExecutable: string;

	/**
	 * @param javaExecutable - The java to run the launcher on: an absolute path, or `java` of the PATH
	 */
	constructor(config: CamelLauncherExecutorConfig, jarPath: string, javaExecutable: string) {
		super(config, {
			executable: CamelCommandBuilder.strongQuote(javaExecutable),
			prefixArgs: ['-jar', CamelCommandBuilder.strongQuote(jarPath)],
		});
		this.jarPath = jarPath;
		this.javaExecutable = javaExecutable;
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
			// VS Code quotes a command only when it has a space: unquoted, Git Bash drops the backslashes of C:\jdk-21\bin\java.exe
			executable: CamelCommandBuilder.strongQuote(this.javaExecutable),
			prefixArgs: [...getRuntimeSystemProperties(catalogService, catalog), '-jar', CamelCommandBuilder.strongQuote(this.jarPath)],
		};
	}

	getJarPath(): string {
		return this.jarPath;
	}

	getJavaExecutable(): string {
		return this.javaExecutable;
	}

	async isAvailable(): Promise<boolean> {
		if (!existsSync(this.jarPath)) {
			return false;
		}
		try {
			execFileSync(this.javaExecutable, ['-version'], { stdio: 'pipe' });
			return true;
		} catch {
			return false;
		}
	}
}
