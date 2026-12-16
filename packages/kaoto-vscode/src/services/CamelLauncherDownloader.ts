import * as fs from 'fs'; // NOSONAR
import * as path from 'path'; // NOSONAR
import * as os from 'os'; // NOSONAR
import { ExtensionContext } from 'vscode';
import { KAOTO_EXECUTOR_TYPE_SETTING_ID } from '../constants';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { downloadFile, downloadIntoPlace, FileDownload, HttpStatusError } from '../utils/Download';
import { isRedHatBuild } from '../utils/Version';

/**
 * Error thrown when Camel Launcher version is not found (404)
 */
export class LauncherNotFoundError extends Error {
	constructor(version: string, url: string) {
		super(
			`Camel Launcher ${version} is not available. This version may not exist in the repository. ` +
				`To run Camel with the selected runtime catalog, install JBang and set "${KAOTO_EXECUTOR_TYPE_SETTING_ID}" to "jbang". ` +
				`Attempted URL: ${url}`,
		);
		this.name = 'LauncherNotFoundError';
	}
}

/**
 * Service for downloading and managing Camel Launcher JAR distributions
 */
export class CamelLauncherDownloader {
	private static readonly MAVEN_CENTRAL_BASE = 'https://repo1.maven.org/maven2/org/apache/camel/camel-launcher';
	private static readonly REDHAT_MAVEN_BASE = 'https://maven.repository.redhat.com/ga/org/apache/camel/camel-launcher';
	/** Downloads that are running, by JAR path, shared by all instances, with the controller that stops each one */
	private static readonly downloadsInProgress = new Map<string, { download: Promise<void>; abort: AbortController }>();
	private readonly storageDir: string;

	constructor(
		context?: ExtensionContext,
		customStorageDir?: string,
		private readonly download: FileDownload = downloadFile,
	) {
		// Use custom storage dir, extension global storage, or fallback to temp
		this.storageDir = customStorageDir || context?.globalStorageUri.fsPath || path.join(os.tmpdir(), 'vscode-kaoto-camel-launcher');

		// Ensure storage directory exists
		if (!fs.existsSync(this.storageDir)) {
			fs.mkdirSync(this.storageDir, { recursive: true });
		}
	}

	/**
	 * Ensure Camel Launcher is available, downloading if necessary
	 * @param version - Camel version to download
	 * @returns Path to the camel launcher JAR file
	 */
	async ensureLauncher(version: string): Promise<string> {
		const launcherDir = this.getLauncherDirectory(version);
		const jarPath = path.join(launcherDir, `camel-launcher-${version}.jar`);

		// Check if JAR already exists
		if (fs.existsSync(jarPath)) {
			KaotoOutputChannel.logInfo(`Camel Launcher ${version} already available at: ${jarPath}`);
			return jarPath;
		}

		await this.downloadOnce(version, launcherDir, jarPath);
		return jarPath;
	}

	/**
	 * Start the download of the JAR, or join the one that is running for the same path,
	 * also when another downloader instance started it. The entry is dropped when the
	 * download ends, so that the next call tries again after a failure.
	 */
	private downloadOnce(version: string, launcherDir: string, jarPath: string): Promise<void> {
		const runningDownload = CamelLauncherDownloader.downloadsInProgress.get(jarPath);
		if (runningDownload) {
			return runningDownload.download;
		}

		KaotoOutputChannel.logInfo(`Downloading Camel Launcher ${version}...`);
		const abort = new AbortController();
		const download = this.downloadLauncher(version, launcherDir, abort.signal).finally(() => {
			CamelLauncherDownloader.downloadsInProgress.delete(jarPath);
		});
		CamelLauncherDownloader.downloadsInProgress.set(jarPath, { download, abort });
		return download;
	}

	/**
	 * Stops the running downloads of all instances and waits until they end, so that each removes its partial file.
	 * The extension calls it when it stops: VS Code ends the extension host right after, and a download that is still
	 * running then keeps its partial file in the storage.
	 */
	static async cancelRunningDownloads(): Promise<void> {
		const runningDownloads = [...CamelLauncherDownloader.downloadsInProgress.values()];
		for (const { abort } of runningDownloads) {
			abort.abort();
		}
		await Promise.allSettled(runningDownloads.map(({ download }) => download));
	}

	/**
	 * Get Maven repository base URL for the version
	 */
	private getMavenBaseUrl(version: string): string {
		return isRedHatBuild(version) ? CamelLauncherDownloader.REDHAT_MAVEN_BASE : CamelLauncherDownloader.MAVEN_CENTRAL_BASE;
	}

	/**
	 * Download Camel Launcher JAR from appropriate Maven repository
	 */
	private async downloadLauncher(version: string, targetDir: string, signal: AbortSignal): Promise<void> {
		const jarPath = path.join(targetDir, `camel-launcher-${version}.jar`);
		const mavenBaseUrl = this.getMavenBaseUrl(version);
		const downloadUrl = `${mavenBaseUrl}/${version}/camel-launcher-${version}.jar`;

		try {
			KaotoOutputChannel.logInfo(`Downloading JAR from: ${downloadUrl}`);
			await downloadIntoPlace(this.download, downloadUrl, jarPath, { signal });
			KaotoOutputChannel.logInfo(`JAR downloaded successfully to: ${jarPath}`);
		} catch (error) {
			// Handle 404 errors with a specific error type
			if (error instanceof HttpStatusError && error.statusCode === 404) {
				throw new LauncherNotFoundError(version, downloadUrl);
			}
			// For other errors, throw with details
			throw new Error(`Failed to download Camel Launcher ${version} from ${downloadUrl}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	/**
	 * Get launcher directory for specific version
	 */
	private getLauncherDirectory(version: string): string {
		return path.join(this.storageDir, `camel-launcher-${version}`);
	}

	/**
	 * Get storage directory
	 */
	getStorageDirectory(): string {
		return this.storageDir;
	}
}
