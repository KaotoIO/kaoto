import * as fs from 'fs'; // NOSONAR
import * as path from 'path'; // NOSONAR
import * as os from 'os'; // NOSONAR
import { Disposable, ExtensionContext } from 'vscode';
import { KAOTO_EXECUTOR_TYPE_SETTING_ID } from '../constants';
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { downloadFile, downloadIntoPlace, FileDownload, HttpStatusError } from '../utils/Download';
import { isRedHatBuild } from '../utils/Version';

/**
 * Error thrown when Camel Launcher version is not found (404)
 */
export class LauncherNotFoundError extends Error {
	constructor(
		readonly version: string,
		url: string,
	) {
		super(
			`Camel Launcher ${version} is not available. This version may not exist in the repository. ` +
				`To run Camel with the selected runtime catalog, install JBang and set "${KAOTO_EXECUTOR_TYPE_SETTING_ID}" to "jbang". ` +
				`Attempted URL: ${url}`,
		);
		this.name = 'LauncherNotFoundError';
	}
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** A launcher that no window used for this long is removed */
const UNUSED_LAUNCHER_MAX_DAYS = 30;
/** How long after Kaoto starts the window removes the unused launchers, so that the cleanup does not slow down the start */
const CLEANUP_DELAY_MS = 5 * 60 * 1000;
const LAUNCHER_DIRECTORY_PREFIX = 'camel-launcher-';
/** File in a launcher folder whose modification time tells when a window last used that launcher */
const LAST_USED_MARK = 'last-used';
/** A launcher version such as 4.24.0-SNAPSHOT or 4.22.1.redhat-00021, with nothing that leads out of the storage folder */
const VALID_LAUNCHER_VERSION = /^\d[\w.-]*$/;
/** The errors of a removal while another window removes the same launcher */
const REMOVED_BY_ANOTHER_WINDOW_CODES = new Set(['ENOENT', 'EPERM']);

function getErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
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
		// the version comes from the selected catalog and becomes part of a folder name, a file name and the download URL
		if (!VALID_LAUNCHER_VERSION.test(version)) {
			throw new Error(`Camel Launcher version "${version}" is not valid: it must start with a digit and contain only letters, digits, ".", "-" and "_"`);
		}
		const launcherDir = this.getLauncherDirectory(version);
		const jarPath = path.join(launcherDir, `camel-launcher-${version}.jar`);
		// before the download, so that the cleanup of another window keeps a launcher that is being downloaded
		await this.markAsUsed(launcherDir);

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
			throw new Error(`Failed to download Camel Launcher ${version} from ${downloadUrl}: ${getErrorMessage(error)}`);
		}
	}

	/** Sets the last-used time of the launcher folder to now; a failure is logged, as the launcher works without it */
	private async markAsUsed(launcherDir: string): Promise<void> {
		const markPath = path.join(launcherDir, LAST_USED_MARK);
		try {
			await fs.promises.mkdir(launcherDir, { recursive: true });
			const now = new Date();
			await fs.promises.utimes(markPath, now, now).catch(() => fs.promises.writeFile(markPath, ''));
		} catch (error) {
			KaotoOutputChannel.logWarning(`Could not mark ${launcherDir} as used: ${getErrorMessage(error)}`);
		}
	}

	/**
	 * Removes the unused launchers once, after the delay, without delaying the caller.
	 * @returns a disposable that cancels the cleanup if it has not started yet
	 */
	removeUnusedLaunchersLater(delayMs: number = CLEANUP_DELAY_MS): Disposable {
		const timer = setTimeout(() => {
			this.removeUnusedLaunchers().catch((error) => KaotoOutputChannel.logError('Failed to remove the unused Camel Launchers', error));
		}, delayMs);
		return new Disposable(() => clearTimeout(timer));
	}

	/**
	 * Removes from the storage the launcher folders that no window used for 30 days. Every window runs it on the shared
	 * storage, so a folder can be gone or being removed by another window. A folder that cannot be removed, such as one
	 * whose JAR a running launcher holds open on Windows, is logged and left for the next cleanup.
	 * @param now the current time in milliseconds
	 */
	async removeUnusedLaunchers(now: number = Date.now()): Promise<void> {
		KaotoOutputChannel.logInfo(`Removing the Camel Launchers not used for ${UNUSED_LAUNCHER_MAX_DAYS} days from ${this.storageDir}`);
		const entries = await fs.promises.readdir(this.storageDir, { withFileTypes: true });
		let removedCount = 0;
		for (const entry of entries) {
			if (!entry.isDirectory() || !entry.name.startsWith(LAUNCHER_DIRECTORY_PREFIX)) {
				continue;
			}
			const launcherDir = path.join(this.storageDir, entry.name);
			const unusedForMs = now - (await this.getLastUsedTime(launcherDir, entry.name));
			if (unusedForMs > UNUSED_LAUNCHER_MAX_DAYS * DAY_MS && (await this.removeLauncher(launcherDir))) {
				removedCount++;
			}
		}
		KaotoOutputChannel.logInfo(`Camel Launcher cleanup done: removed ${removedCount} launcher folders`);
	}

	/** @returns when a window last used the launcher: the time of its mark, else of its JAR (launchers of older Kaoto versions have no mark), else of its folder */
	private async getLastUsedTime(launcherDir: string, directoryName: string): Promise<number> {
		for (const candidate of [path.join(launcherDir, LAST_USED_MARK), path.join(launcherDir, `${directoryName}.jar`), launcherDir]) {
			try {
				return (await fs.promises.stat(candidate)).mtimeMs;
			} catch {
				// try the next one
			}
		}
		return Number.POSITIVE_INFINITY;
	}

	/** @returns whether this cleanup removed the folder */
	private async removeLauncher(launcherDir: string): Promise<boolean> {
		try {
			await fs.promises.rm(launcherDir, { recursive: true, force: true });
			KaotoOutputChannel.logInfo(`Removed the unused Camel Launcher ${launcherDir}`);
			return true;
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code && REMOVED_BY_ANOTHER_WINDOW_CODES.has(code)) {
				KaotoOutputChannel.logInfo(`Did not remove ${launcherDir}: another window is removing it (${code})`);
			} else {
				KaotoOutputChannel.logWarning(`Could not remove ${launcherDir}, the next cleanup tries again: ${getErrorMessage(error)}`);
			}
			return false;
		}
	}

	/**
	 * Get launcher directory for specific version
	 */
	private getLauncherDirectory(version: string): string {
		return path.join(this.storageDir, `${LAUNCHER_DIRECTORY_PREFIX}${version}`);
	}

	/**
	 * Get storage directory
	 */
	getStorageDirectory(): string {
		return this.storageDir;
	}
}
