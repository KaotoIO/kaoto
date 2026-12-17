import { assert } from 'chai';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';
import { CamelLauncherDownloader, LauncherNotFoundError } from '../../services/CamelLauncherDownloader';
import { FileDownload, HttpStatusError } from '../../utils/Download';
import { isRedHatBuild } from '../../utils/Version';

/**
 * A download that is still running until `finishDownload` is called. `downloadStarted` resolves once the
 * download has begun, so that a test can make a second call while the first one is downloading.
 */
function createPausedDownload() {
	const requestedUrls: string[] = [];
	let markStarted!: () => void;
	const downloadStarted = new Promise<void>((resolve) => {
		markStarted = resolve;
	});
	let finishDownload!: () => void;
	const downloadFinished = new Promise<void>((resolve) => {
		finishDownload = resolve;
	});
	const download: FileDownload = async (url, targetPath) => {
		requestedUrls.push(url);
		markStarted();
		await downloadFinished;
		await fs.promises.writeFile(targetPath, 'downloaded jar content');
	};
	return { download, requestedUrls, downloadStarted, finishDownload };
}

/**
 * A download that writes part of the JAR and then runs until its signal aborts it, as a download does when the
 * extension stops during it. `downloadStarted` resolves once the partial file is written.
 */
function createAbortableDownload() {
	let markStarted!: () => void;
	const downloadStarted = new Promise<void>((resolve) => {
		markStarted = resolve;
	});
	const download: FileDownload = async (_url, targetPath, _onProgress, signal) => {
		await fs.promises.writeFile(targetPath, 'partial content');
		markStarted();
		await new Promise<void>((_resolve, reject) => {
			signal?.addEventListener('abort', () => reject(signal.reason));
		});
	};
	return { download, downloadStarted };
}

suite('CamelLauncherDownloader Tests', () => {
	let downloader: CamelLauncherDownloader;
	let testStoragePath: string;

	setup(() => {
		// Create a temporary storage path for testing
		testStoragePath = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-launcher-storage-'));
		// Pass undefined for context and use custom storage dir
		downloader = new CamelLauncherDownloader(undefined, testStoragePath);
	});

	teardown(() => {
		// Cleanup test storage
		if (fs.existsSync(testStoragePath)) {
			fs.rmSync(testStoragePath, { recursive: true, force: true });
		}
	});

	test('Should get storage directory', () => {
		const storageDir = downloader.getStorageDirectory();

		assert.equal(storageDir, testStoragePath);
	});

	test('Should create storage directory if it does not exist', () => {
		const newStoragePath = path.join(testStoragePath, 'new-test-storage');

		const newDownloader = new CamelLauncherDownloader(undefined, newStoragePath);

		// Storage path should be created
		assert.isTrue(fs.existsSync(newStoragePath));
		assert.equal(newDownloader.getStorageDirectory(), newStoragePath);
	});

	test('Should return cached JAR path if launcher already exists', async () => {
		const version = '4.18.0';
		const launcherDir = path.join(testStoragePath, `camel-launcher-${version}`);

		// Create the directory structure with JAR
		fs.mkdirSync(launcherDir, { recursive: true });

		// Create JAR file
		const jarPath = path.join(launcherDir, `camel-launcher-${version}.jar`);
		fs.writeFileSync(jarPath, 'fake jar content');

		// Should return cached JAR path without downloading
		const result = await downloader.ensureLauncher(version);

		assert.equal(result, jarPath);
	});

	test('Should mark an available launcher as used', async () => {
		const version = '4.18.0';
		const launcherDir = path.join(testStoragePath, `camel-launcher-${version}`);
		fs.mkdirSync(launcherDir, { recursive: true });
		fs.writeFileSync(path.join(launcherDir, `camel-launcher-${version}.jar`), 'fake jar content');
		const before = Date.now() - 1000;

		await downloader.ensureLauncher(version);

		assert.isAtLeast(fs.statSync(path.join(launcherDir, 'last-used')).mtimeMs, before);
	});

	test('Should mark a launcher as used before its download starts', async () => {
		const version = '4.18.0';
		let markedBeforeDownload = false;
		const download: FileDownload = async (_url, targetPath) => {
			markedBeforeDownload = fs.existsSync(path.join(testStoragePath, `camel-launcher-${version}`, 'last-used'));
			await fs.promises.writeFile(targetPath, 'downloaded jar content');
		};

		await new CamelLauncherDownloader(undefined, testStoragePath, download).ensureLauncher(version);

		assert.isTrue(markedBeforeDownload);
	});

	test('Should return an available launcher and warn when it cannot be marked as used', async () => {
		const version = '4.18.0';
		const launcherDir = path.join(testStoragePath, `camel-launcher-${version}`);
		fs.mkdirSync(launcherDir, { recursive: true });
		const jarPath = path.join(launcherDir, `camel-launcher-${version}.jar`);
		fs.writeFileSync(jarPath, 'fake jar content');
		// as in a read-only storage: neither updating nor creating the mark works
		const { utimes, writeFile } = fs.promises;
		const logWarning = KaotoOutputChannel.logWarning;
		const warningLogs: string[] = [];
		fs.promises.utimes = () => Promise.reject(new Error('EROFS: read-only file system'));
		fs.promises.writeFile = () => Promise.reject(new Error('EROFS: read-only file system'));
		KaotoOutputChannel.logWarning = (message: string) => {
			warningLogs.push(message);
		};

		try {
			const result = await downloader.ensureLauncher(version);

			assert.equal(result, jarPath);
			assert.isFalse(fs.existsSync(path.join(launcherDir, 'last-used')));
			assert.isTrue(warningLogs.some((message) => message.includes(launcherDir) && message.includes('EROFS')));
		} finally {
			fs.promises.utimes = utimes;
			fs.promises.writeFile = writeFile;
			KaotoOutputChannel.logWarning = logWarning;
		}
	});

	test('Should find launcher JAR in directory', async () => {
		const version = '4.18.0';
		const launcherDir = path.join(testStoragePath, `camel-launcher-${version}`);

		// Create the directory structure
		fs.mkdirSync(launcherDir, { recursive: true });

		// Create JAR file
		const jarPath = path.join(launcherDir, `camel-launcher-${version}.jar`);
		fs.writeFileSync(jarPath, 'fake jar content');

		// Should find the JAR
		const result = await downloader.ensureLauncher(version);

		assert.equal(result, jarPath);
		assert.isTrue(fs.existsSync(result));
	});

	test('Should handle missing launcher directory gracefully', async () => {
		const version = '999.999.999';
		const launcherDir = path.join(testStoragePath, `camel-launcher-${version}`);

		// Ensure directory doesn't exist
		if (fs.existsSync(launcherDir)) {
			fs.rmSync(launcherDir, { recursive: true, force: true });
		}

		// Inject a download that answers HTTP 404 without hitting the network
		const notFoundDownload: FileDownload = (url) => Promise.reject(new HttpStatusError(404, url));
		const notFoundDownloader = new CamelLauncherDownloader(undefined, testStoragePath, notFoundDownload);

		try {
			await notFoundDownloader.ensureLauncher(version);
			assert.fail('Should have thrown an error');
		} catch (error) {
			assert.instanceOf(error, LauncherNotFoundError);
			assert.include(error.message, 'is not available');
			// the hint comes before the URL, so a collapsed notification shows it
			assert.match(error.message, /set "kaoto\.executor\.type" to "jbang"\. Attempted URL: /);
		}
	});

	test('Should download the launcher JAR from Maven Central into the storage', async () => {
		const version = '4.18.0';
		const requestedUrls: string[] = [];
		const download: FileDownload = async (url, targetPath) => {
			requestedUrls.push(url);
			await fs.promises.writeFile(targetPath, 'downloaded jar content');
		};
		const launcherDir = path.join(testStoragePath, `camel-launcher-${version}`);

		const result = await new CamelLauncherDownloader(undefined, testStoragePath, download).ensureLauncher(version);

		assert.equal(result, path.join(launcherDir, `camel-launcher-${version}.jar`));
		assert.equal(fs.readFileSync(result, 'utf8'), 'downloaded jar content');
		assert.deepEqual(requestedUrls, [`https://repo1.maven.org/maven2/org/apache/camel/camel-launcher/${version}/camel-launcher-${version}.jar`]);
		assert.deepEqual(fs.readdirSync(launcherDir), [`camel-launcher-${version}.jar`, 'last-used']);
	});

	test('Should download a RedHat build from the RedHat Maven repository', async () => {
		const version = '4.14.2.redhat-00006';
		const requestedUrls: string[] = [];
		const download: FileDownload = async (url, targetPath) => {
			requestedUrls.push(url);
			await fs.promises.writeFile(targetPath, 'downloaded jar content');
		};

		await new CamelLauncherDownloader(undefined, testStoragePath, download).ensureLauncher(version);

		assert.deepEqual(requestedUrls, [`https://maven.repository.redhat.com/ga/org/apache/camel/camel-launcher/${version}/camel-launcher-${version}.jar`]);
	});

	test('Should download a snapshot version', async () => {
		const version = '4.24.0-SNAPSHOT';
		const download: FileDownload = async (_url, targetPath) => {
			await fs.promises.writeFile(targetPath, 'downloaded jar content');
		};

		const result = await new CamelLauncherDownloader(undefined, testStoragePath, download).ensureLauncher(version);

		assert.equal(result, path.join(testStoragePath, `camel-launcher-${version}`, `camel-launcher-${version}.jar`));
	});

	for (const version of ['4/../../outside', String.raw`4\..\..\outside`, '..', '']) {
		test(`Should reject the version "${version}" without creating or downloading anything`, async () => {
			const storageDir = path.join(testStoragePath, 'storage');
			const requestedUrls: string[] = [];
			const download: FileDownload = async (url) => {
				requestedUrls.push(url);
			};
			const nestedDownloader = new CamelLauncherDownloader(undefined, storageDir, download);

			try {
				await nestedDownloader.ensureLauncher(version);
				assert.fail('Expected an error for the version');
			} catch (error) {
				assert.equal(
					(error as Error).message,
					`Camel Launcher version "${version}" is not valid: it must start with a digit and contain only letters, digits, ".", "-" and "_"`,
				);
			}

			assert.deepEqual(fs.readdirSync(testStoragePath), ['storage']);
			assert.isEmpty(fs.readdirSync(storageDir));
			assert.isEmpty(requestedUrls);
		});
	}

	test('Should keep no partial JAR when the download fails', async () => {
		const version = '4.18.0';
		const failingDownload: FileDownload = async (_url, targetPath) => {
			await fs.promises.writeFile(targetPath, 'partial content');
			throw new Error('No data for 60 seconds');
		};
		const failingDownloader = new CamelLauncherDownloader(undefined, testStoragePath, failingDownload);

		try {
			await failingDownloader.ensureLauncher(version);
			assert.fail('Should have thrown an error');
		} catch (error) {
			assert.notInstanceOf(error, LauncherNotFoundError);
			assert.include((error as Error).message, `Failed to download Camel Launcher ${version}`);
			assert.include((error as Error).message, 'No data for 60 seconds');
		}
		assert.deepEqual(fs.readdirSync(path.join(testStoragePath, `camel-launcher-${version}`)), ['last-used']);
	});

	test('Should join the running download for a call on the same downloader', async () => {
		const version = '4.18.0';
		const { download, requestedUrls, downloadStarted, finishDownload } = createPausedDownload();
		const sharedDownloader = new CamelLauncherDownloader(undefined, testStoragePath, download);

		const firstCall = sharedDownloader.ensureLauncher(version);
		await downloadStarted;
		const secondCall = sharedDownloader.ensureLauncher(version);
		finishDownload();
		const results = await Promise.all([firstCall, secondCall]);

		assert.lengthOf(requestedUrls, 1);
		assert.equal(results[0], results[1]);
	});

	test('Should join the running download for a call on another downloader with the same storage', async () => {
		const version = '4.18.0';
		const { download, requestedUrls, downloadStarted, finishDownload } = createPausedDownload();

		const firstCall = new CamelLauncherDownloader(undefined, testStoragePath, download).ensureLauncher(version);
		await downloadStarted;
		const secondCall = new CamelLauncherDownloader(undefined, testStoragePath, download).ensureLauncher(version);
		finishDownload();
		await Promise.all([firstCall, secondCall]);

		assert.lengthOf(requestedUrls, 1);
	});

	test('Should stop a running download and keep no partial JAR when the running downloads are cancelled', async () => {
		const version = '4.18.0';
		const { download, downloadStarted } = createAbortableDownload();
		const outcome = new CamelLauncherDownloader(undefined, testStoragePath, download).ensureLauncher(version).then(
			() => 'downloaded',
			() => 'failed',
		);
		await downloadStarted;

		await CamelLauncherDownloader.cancelRunningDownloads();

		assert.equal(await outcome, 'failed');
		assert.deepEqual(fs.readdirSync(path.join(testStoragePath, `camel-launcher-${version}`)), ['last-used']);
	});

	test('Should download again after the running downloads were cancelled', async () => {
		const version = '4.18.0';
		const { download: abortableDownload, downloadStarted } = createAbortableDownload();
		const cancelledCall = new CamelLauncherDownloader(undefined, testStoragePath, abortableDownload).ensureLauncher(version).catch(() => undefined);
		await downloadStarted;
		await CamelLauncherDownloader.cancelRunningDownloads();
		await cancelledCall;
		const download: FileDownload = async (_url, targetPath) => {
			await fs.promises.writeFile(targetPath, 'downloaded jar content');
		};

		const result = await new CamelLauncherDownloader(undefined, testStoragePath, download).ensureLauncher(version);

		assert.equal(fs.readFileSync(result, 'utf8'), 'downloaded jar content');
	});

	test('Should download again after a failed download', async () => {
		const version = '4.18.0';
		let attempts = 0;
		const failingOnceDownload: FileDownload = async (_url, targetPath) => {
			attempts++;
			if (attempts === 1) {
				throw new Error('Connection reset');
			}
			await fs.promises.writeFile(targetPath, 'downloaded jar content');
		};
		const retryingDownloader = new CamelLauncherDownloader(undefined, testStoragePath, failingOnceDownload);

		try {
			await retryingDownloader.ensureLauncher(version);
			assert.fail('Should have thrown an error');
		} catch (error) {
			assert.include((error as Error).message, 'Connection reset');
		}
		const result = await retryingDownloader.ensureLauncher(version);

		assert.equal(attempts, 2);
		assert.equal(fs.readFileSync(result, 'utf8'), 'downloaded jar content');
	});

	test('Should return JAR path directly', async () => {
		const version = '4.18.0';
		const launcherDir = path.join(testStoragePath, `camel-launcher-${version}`);
		fs.mkdirSync(launcherDir, { recursive: true });

		// Create JAR file
		const jarPath = path.join(launcherDir, `camel-launcher-${version}.jar`);
		fs.writeFileSync(jarPath, 'fake jar content');

		const result = await downloader.ensureLauncher(version);

		// Should return JAR path directly (not wrapper script)
		assert.equal(result, jarPath);
		assert.isTrue(result.endsWith('.jar'));
	});

	test('Should detect RedHat build versions', () => {
		assert.isTrue(isRedHatBuild('4.14.2.redhat-00006'));
		assert.isTrue(isRedHatBuild('4.14.2.redhat-00019'));
		assert.isFalse(isRedHatBuild('4.18.0'));
		assert.isFalse(isRedHatBuild('4.14.5'));
	});

	test('Should use RedHat Maven repository for RedHat builds', () => {
		// Access private method through any cast for testing
		const downloaderAny = downloader as any;

		const redhatUrl = downloaderAny.getMavenBaseUrl('4.14.2.redhat-00006');
		const communityUrl = downloaderAny.getMavenBaseUrl('4.18.0');

		assert.include(redhatUrl, 'maven.repository.redhat.com');
		assert.include(communityUrl, 'repo1.maven.org');
	});
});

suite('CamelLauncherDownloader - removeUnusedLaunchers', () => {
	const DAY_MS = 24 * 60 * 60 * 1000;
	const now = Date.UTC(2026, 11, 16);
	let storage: string;
	let downloader: CamelLauncherDownloader;
	let infoLogs: string[];
	let warningLogs: string[];
	const restores: (() => void)[] = [];

	/** Sets the modification time of a file or folder to the given number of days before `now` */
	function age(filePath: string, days: number): void {
		const time = new Date(now - days * DAY_MS);
		fs.utimesSync(filePath, time, time);
	}

	/** Creates a launcher folder with its JAR; `lastUsedDaysAgo` adds the last-used mark, older launchers have none */
	function createLauncher(version: string, { jarDaysAgo, lastUsedDaysAgo }: { jarDaysAgo: number; lastUsedDaysAgo?: number }): string {
		const launcherDir = path.join(storage, `camel-launcher-${version}`);
		fs.mkdirSync(launcherDir, { recursive: true });
		const jarPath = path.join(launcherDir, `camel-launcher-${version}.jar`);
		fs.writeFileSync(jarPath, 'fake jar content');
		age(jarPath, jarDaysAgo);
		if (lastUsedDaysAgo !== undefined) {
			const markPath = path.join(launcherDir, 'last-used');
			fs.writeFileSync(markPath, '');
			age(markPath, lastUsedDaysAgo);
		}
		age(launcherDir, jarDaysAgo);
		return launcherDir;
	}

	function createPartialDownload(version: string, daysAgo: number): string {
		const launcherDir = path.join(storage, `camel-launcher-${version}`);
		fs.mkdirSync(launcherDir, { recursive: true });
		const partPath = path.join(launcherDir, `camel-launcher-${version}.jar.1234-${daysAgo}.part`);
		fs.writeFileSync(partPath, 'partial content');
		age(partPath, daysAgo);
		return partPath;
	}

	function stubLog(key: 'logInfo' | 'logWarning', logs: string[]): void {
		const original = KaotoOutputChannel[key];
		KaotoOutputChannel[key] = (message: string) => {
			logs.push(message);
		};
		restores.push(() => {
			KaotoOutputChannel[key] = original;
		});
	}

	/** Makes the removal of the given folder fail with the given error code */
	function rejectRemovalOf(dir: string, code: string): void {
		const rm = fs.promises.rm;
		fs.promises.rm = (target, options) =>
			String(target) === dir ? Promise.reject(Object.assign(new Error(`${code}: cannot remove ${dir}`), { code })) : rm(target, options);
		restores.push(() => {
			fs.promises.rm = rm;
		});
	}

	async function waitUntil(condition: () => boolean): Promise<void> {
		for (let attempt = 0; attempt < 100 && !condition(); attempt++) {
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
	}

	setup(() => {
		storage = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-launcher-cleanup-'));
		downloader = new CamelLauncherDownloader(undefined, storage);
		infoLogs = [];
		warningLogs = [];
		stubLog('logInfo', infoLogs);
		stubLog('logWarning', warningLogs);
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
		fs.rmSync(storage, { recursive: true, force: true });
	});

	test('Should remove a launcher that was not used for more than 30 days', async () => {
		const launcherDir = createLauncher('4.14.9', { jarDaysAgo: 90, lastUsedDaysAgo: 31 });

		await downloader.removeUnusedLaunchers(now);

		assert.isFalse(fs.existsSync(launcherDir));
	});

	test('Should keep a launcher that was used in the last 30 days', async () => {
		const launcherDir = createLauncher('4.14.9', { jarDaysAgo: 90, lastUsedDaysAgo: 29 });

		await downloader.removeUnusedLaunchers(now);

		assert.isTrue(fs.existsSync(launcherDir));
	});

	test('Should go by the JAR date for a launcher without a last-used mark', async () => {
		const oldLauncher = createLauncher('4.14.9', { jarDaysAgo: 31 });
		const recentLauncher = createLauncher('4.18.0', { jarDaysAgo: 2 });

		await downloader.removeUnusedLaunchers(now);

		assert.isFalse(fs.existsSync(oldLauncher));
		assert.isTrue(fs.existsSync(recentLauncher));
	});

	test('Should go by the folder date for a launcher folder with neither a mark nor a JAR', async () => {
		const partPath = createPartialDownload('4.14.9', 40);
		const launcherDir = path.dirname(partPath);
		age(launcherDir, 40);

		await downloader.removeUnusedLaunchers(now);

		assert.isFalse(fs.existsSync(launcherDir));
	});

	test('Should leave other files and folders of the storage alone', async () => {
		const lspDir = path.join(storage, 'camel-lsp-server');
		fs.mkdirSync(lspDir);
		age(lspDir, 90);
		const otherFile = path.join(storage, 'camel-launcher-notes.txt');
		fs.writeFileSync(otherFile, '');
		age(otherFile, 90);

		await downloader.removeUnusedLaunchers(now);

		assert.isTrue(fs.existsSync(lspDir));
		assert.isTrue(fs.existsSync(otherFile));
	});

	test('Should warn about a launcher it cannot remove and remove the others', async () => {
		const lockedLauncher = createLauncher('4.10.7', { jarDaysAgo: 90, lastUsedDaysAgo: 60 });
		const unusedLauncher = createLauncher('4.14.9', { jarDaysAgo: 90, lastUsedDaysAgo: 60 });
		// as on Windows, where a running launcher holds its JAR open
		rejectRemovalOf(lockedLauncher, 'EBUSY');

		await downloader.removeUnusedLaunchers(now);

		assert.isTrue(fs.existsSync(lockedLauncher));
		assert.isFalse(fs.existsSync(unusedLauncher));
		assert.isTrue(warningLogs.some((message) => message.includes(lockedLauncher)));
	});

	for (const code of ['ENOENT', 'EPERM']) {
		test(`Should not warn when another window is removing the launcher at the same time (${code})`, async () => {
			const launcherDir = createLauncher('4.14.9', { jarDaysAgo: 90, lastUsedDaysAgo: 60 });
			rejectRemovalOf(launcherDir, code);

			await downloader.removeUnusedLaunchers(now);

			assert.isEmpty(warningLogs);
			assert.isTrue(infoLogs.some((message) => message.includes(launcherDir)));
		});
	}

	test('Should log the start, each removed launcher and the number removed', async () => {
		const launcherDir = createLauncher('4.14.9', { jarDaysAgo: 90, lastUsedDaysAgo: 60 });
		createLauncher('4.23.0', { jarDaysAgo: 90, lastUsedDaysAgo: 1 });

		await downloader.removeUnusedLaunchers(now);

		assert.match(infoLogs[0], /^Removing the Camel Launchers not used for 30 days/);
		assert.isTrue(infoLogs.some((message) => message.includes(launcherDir)));
		assert.match(infoLogs.at(-1)!, /removed 1 /);
	});

	suite('removeUnusedLaunchersLater', () => {
		test('Should remove the unused launchers once the delay is over', async () => {
			const launcherDir = createLauncher('4.14.9', { jarDaysAgo: 400, lastUsedDaysAgo: 400 });

			downloader.removeUnusedLaunchersLater(10);
			await waitUntil(() => !fs.existsSync(launcherDir));

			assert.isFalse(fs.existsSync(launcherDir));
		});

		test('Should log an error and no result when the storage cannot be read', async () => {
			fs.rmSync(storage, { recursive: true, force: true });
			// a file in place of the storage folder makes reading it fail with ENOTDIR
			fs.writeFileSync(storage, '');
			const errors: { message: string; error: unknown }[] = [];
			const logError = KaotoOutputChannel.logError;
			KaotoOutputChannel.logError = (message: string, error?: unknown) => {
				errors.push({ message, error });
			};
			restores.push(() => {
				KaotoOutputChannel.logError = logError;
			});

			downloader.removeUnusedLaunchersLater(10);
			await waitUntil(() => errors.length > 0);

			assert.lengthOf(errors, 1);
			assert.equal(errors[0].message, 'Failed to remove the unused Camel Launchers');
			assert.equal((errors[0].error as NodeJS.ErrnoException).code, 'ENOTDIR');
			assert.isFalse(infoLogs.some((message) => message.startsWith('Camel Launcher cleanup done')));
		});

		test('Should not remove anything when disposed before the delay is over', async () => {
			const launcherDir = createLauncher('4.14.9', { jarDaysAgo: 400, lastUsedDaysAgo: 400 });

			downloader.removeUnusedLaunchersLater(10).dispose();
			await new Promise((resolve) => setTimeout(resolve, 100));

			assert.isTrue(fs.existsSync(launcherDir));
		});
	});
});
