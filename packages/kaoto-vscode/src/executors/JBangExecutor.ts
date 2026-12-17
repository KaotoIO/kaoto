import { Uri } from 'vscode';
import { BaseExecutor } from './BaseExecutor';
import { CamelCommandBuilder, CommandBuilderConfig } from './builders/CamelCommandBuilder';
import { JBangExecutorConfig } from './types/ExecutorConfig';
import { CommandContext } from './types/ExecutorTypes';
import { getRuntimeSystemProperties } from './helpers/RuntimeSystemProperties';
import { KaotoCatalogService } from '../services/KaotoCatalogService';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { JBangService } from '../services/JBangService';
import { DEFAULT_CAMEL_VERSION_FALLBACK, MIN_CAMEL_VERSION_FOR_TEST } from '../constants';

export class JBangExecutor extends BaseExecutor {
	private static readonly JBANG_EXECUTABLE = 'jbang';

	/** The check of jbang that succeeded or is running; calls at the same time share it */
	private availabilityCheck: Promise<boolean> | undefined;

	constructor(config: JBangExecutorConfig) {
		super(config, {
			executable: JBangExecutor.JBANG_EXECUTABLE,
			prefixArgs: [],
		});
	}

	protected override async buildCommandBuilderConfig(context?: CommandContext): Promise<CommandBuilderConfig> {
		const catalogService = KaotoCatalogService.getInstance();
		const resourceUri = context?.cwd ? Uri.file(context.cwd) : undefined;
		const catalog = await catalogService.getSelectedIntegrationCatalog(resourceUri);

		const rawCliVersion = catalogService.getCliVersionForJBang(catalog) || DEFAULT_CAMEL_VERSION_FALLBACK;
		const cliVersion = context?.command === 'test' ? JBangExecutor.enforceMinVersion(rawCliVersion, MIN_CAMEL_VERSION_FOR_TEST) : rawCliVersion;
		const runtimeSystemProps = getRuntimeSystemProperties(catalogService, catalog);

		return {
			executable: JBangExecutor.JBANG_EXECUTABLE,
			prefixArgs: [CamelCommandBuilder.strongQuote(`-Dcamel.jbang.version=${cliVersion}`), ...runtimeSystemProps, 'camel@apache/camel'],
		};
	}

	/**
	 * Returns `version` if it is >= `minVersion`, otherwise returns `minVersion`.
	 * Compares dot-separated numeric segments; non-numeric (e.g. redhat) builds are
	 * always considered below the minimum and replaced.
	 */
	static enforceMinVersion(version: string, minVersion: string): string {
		const toSegments = (v: string): number[] | undefined => {
			const segments = v.split('.');
			if (segments.some((s) => !/^\d+$/.test(s))) {
				return undefined;
			}
			return segments.map((s) => Number.parseInt(s, 10));
		};
		const cur = toSegments(version);
		const min = toSegments(minVersion);
		if (!cur || !min) {
			return minVersion;
		}
		const len = Math.max(cur.length, min.length);
		for (let i = 0; i < len; i++) {
			const c = cur[i] ?? 0;
			const m = min[i] ?? 0;
			if (c > m) {
				return version;
			}
			if (c < m) {
				return minVersion;
			}
		}
		return version; // equal
	}

	/**
	 * Runs `jbang version` once for this executor: a success is kept, as a change of the settings or of the catalog makes
	 * a new executor. A failure is not kept, so that JBang installed later is found.
	 */
	async isAvailable(): Promise<boolean> {
		this.availabilityCheck ??= this.checkJBang();
		const available = await this.availabilityCheck;
		if (!available) {
			this.availabilityCheck = undefined;
		}
		return available;
	}

	private async checkJBang(): Promise<boolean> {
		try {
			await JBangService.exec('version');
			return true;
		} catch (error) {
			KaotoOutputChannel.logError(`'${JBangExecutor.JBANG_EXECUTABLE} version' failed, so the jbang executor is not available`, error);
			return false;
		}
	}
}
