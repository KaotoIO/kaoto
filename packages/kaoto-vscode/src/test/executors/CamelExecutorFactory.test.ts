import { assert } from 'chai';
import * as vscode from 'vscode';
import { ShellQuoting } from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';
import { MIN_CAMEL_VERSION_FOR_TEST } from '../../constants';
import { CamelExecutorFactory } from '../../executors/CamelExecutorFactory';
import { JBangExecutor } from '../../executors/JBangExecutor';
import { CamelLauncherExecutor } from '../../executors/CamelLauncherExecutor';
import { CamelLauncherDownloader } from '../../services/CamelLauncherDownloader';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { JavaVersionChecker } from '../../utils/JavaVersionChecker';
import { initializeKaotoCatalogService, preserveKaotoCatalogServiceInstance } from '../utils/TestSetup';

suite('CamelExecutorFactory Tests', () => {
	let testStoragePath: string;
	let catalogService: KaotoCatalogService;
	let restoreCatalogServiceInstance: () => void;
	const restores: (() => void)[] = [];

	const stub = (target: object, key: string, value: unknown) => {
		const original = (target as Record<string, unknown>)[key];
		Object.defineProperty(target, key, { value, configurable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true }));
	};

	const findCatalog = (name: string): CatalogLibraryEntry => {
		const found = catalogService.getCatalogs().find((entry) => entry.name === name);
		assert.isDefined(found, `Expected bundled catalog "${name}" to exist`);
		return found!;
	};

	const installMockDownloader = (): string[] => {
		const downloadedVersions: string[] = [];
		const fakeJarPath = path.join(testStoragePath, 'camel-launcher-fake.jar');
		fs.writeFileSync(fakeJarPath, 'fake jar content');
		const mockDownloader = new CamelLauncherDownloader(undefined, testStoragePath);
		mockDownloader.ensureLauncher = async (version: string) => {
			downloadedVersions.push(version);
			return fakeJarPath;
		};
		(CamelExecutorFactory as any).downloader = mockDownloader;
		return downloadedVersions;
	};

	const installPausedMockDownloader = (pausedVersion: string) => {
		const fakeJarPath = path.join(testStoragePath, 'camel-launcher-fake.jar');
		fs.writeFileSync(fakeJarPath, 'fake jar content');
		let markDownloadStarted!: () => void;
		const downloadStarted = new Promise<void>((resolve) => {
			markDownloadStarted = resolve;
		});
		let finishDownload!: () => void;
		const downloadFinished = new Promise<void>((resolve) => {
			finishDownload = resolve;
		});
		const mockDownloader = new CamelLauncherDownloader(undefined, testStoragePath);
		mockDownloader.ensureLauncher = async (version: string) => {
			if (version === pausedVersion) {
				markDownloadStarted();
				await downloadFinished;
			}
			return fakeJarPath;
		};
		(CamelExecutorFactory as any).downloader = mockDownloader;
		return { downloadStarted, finishDownload };
	};

	suiteSetup(async () => {
		restoreCatalogServiceInstance = preserveKaotoCatalogServiceInstance();
		catalogService = await initializeKaotoCatalogService();

		testStoragePath = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-factory-storage-'));
	});

	setup(() => {
		CamelExecutorFactory.resetExecutor();
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	suiteTeardown(async () => {
		CamelExecutorFactory.resetExecutor();
		(CamelExecutorFactory as any).downloader = undefined;
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', undefined, vscode.ConfigurationTarget.Global);
		if (fs.existsSync(testStoragePath)) {
			fs.rmSync(testStoragePath, { recursive: true, force: true });
		}
		restoreCatalogServiceInstance();
	});

	test('Should create JBangExecutor when type is jbang', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'jbang', vscode.ConfigurationTarget.Global);

		const executor = await CamelExecutorFactory.createExecutor();

		assert.instanceOf(executor, JBangExecutor);
	});

	test('Should create CamelLauncherExecutor when type is camel-launcher', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);

		// Inject a mock downloader that returns a fake JAR path without network access
		const fakeJarPath = path.join(testStoragePath, 'camel-launcher-fake.jar');
		fs.writeFileSync(fakeJarPath, 'fake jar content');
		const mockDownloader = new CamelLauncherDownloader(undefined, testStoragePath);
		mockDownloader.ensureLauncher = async () => fakeJarPath;
		(CamelExecutorFactory as any).downloader = mockDownloader;

		const executor = await CamelExecutorFactory.createExecutor();

		assert.instanceOf(executor, CamelLauncherExecutor);
	});

	for (const { lookup, javaExecutable } of [
		{ lookup: { status: 'found', executable: '/opt/jdk 21/bin/java', version: 21 }, javaExecutable: '/opt/jdk 21/bin/java' },
		{ lookup: { status: 'tooOld', executable: '/usr/lib/jvm/java-11/bin/java', version: 11 }, javaExecutable: 'java' },
		{ lookup: { status: 'notFound' }, javaExecutable: 'java' },
	]) {
		test(`Should run the Camel Launcher on ${javaExecutable} when the Java lookup reports ${lookup.status}`, async () => {
			await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
			installMockDownloader();
			const requiredJavaVersions: number[] = [];
			stub(JavaVersionChecker, 'findJava', async (requiredVersion: number) => {
				requiredJavaVersions.push(requiredVersion);
				return lookup;
			});
			// The Java of the lookup does not exist here; isAvailable() has its own tests
			stub(CamelLauncherExecutor.prototype, 'isAvailable', async () => true);

			const executor = await CamelExecutorFactory.createExecutor();
			const result = await executor.execute('run', ['route.camel.yaml']);

			assert.deepEqual(result.execution.command, { value: javaExecutable, quoting: ShellQuoting.Strong });
			assert.deepEqual(requiredJavaVersions, [17]);
		});
	}

	test('Should give the tasks of the Camel Launcher the JDK folder of its Java as JAVA_HOME when it is not the Java of JAVA_HOME', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
		installMockDownloader();
		const jdk = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-factory-jdk-')));
		try {
			fs.writeFileSync(path.join(jdk, 'release'), 'JAVA_VERSION="21"\n');
			fs.mkdirSync(path.join(jdk, 'bin'));
			const java = path.join(jdk, 'bin', 'java');
			fs.writeFileSync(java, '#!/bin/sh\n', { mode: 0o755 });
			fs.writeFileSync(path.join(jdk, 'bin', 'javac'), '#!/bin/sh\n', { mode: 0o755 });
			stub(JavaVersionChecker, 'findJava', async () => ({ status: 'found', executable: java, version: 21 }));
			// isAvailable() has its own tests
			stub(CamelLauncherExecutor.prototype, 'isAvailable', async () => true);

			const executor = await CamelExecutorFactory.createExecutor();
			const result = await executor.execute('run', ['route.camel.yaml']);

			// the task shells of Windows keep the PATH of VS Code
			assert.deepEqual(result.execution.options?.env, process.platform === 'win32' ? undefined : { JAVA_HOME: jdk });
		} finally {
			fs.rmSync(jdk, { recursive: true, force: true });
		}
	});

	test('Should give the tasks of a cached Camel Launcher the JDK that the link of its Java names when they start, after a JDK upgrade', async function () {
		if (process.platform === 'win32') {
			this.skip(); // its links need privileges on Windows, whose tasks get no JAVA_HOME anyway
		}
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
		installMockDownloader();
		const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-factory-jdk-link-')));
		try {
			const writeJdk = (jdk: string) => {
				fs.mkdirSync(path.join(jdk, 'bin'), { recursive: true });
				fs.writeFileSync(path.join(jdk, 'release'), 'JAVA_VERSION="26.0.1"\n');
				fs.writeFileSync(path.join(jdk, 'bin', 'java'), '#!/bin/sh\n', { mode: 0o755 });
				fs.writeFileSync(path.join(jdk, 'bin', 'javac'), '#!/bin/sh\n', { mode: 0o755 });
				return jdk;
			};
			const oldJdk = writeJdk(path.join(folder, 'Cellar', 'openjdk', '26.0.1'));
			const newJdk = writeJdk(path.join(folder, 'Cellar', 'openjdk', '26.0.2'));
			const link = path.join(folder, 'opt', 'openjdk');
			fs.mkdirSync(path.dirname(link));
			fs.symlinkSync(oldJdk, link);
			stub(JavaVersionChecker, 'findJava', async () => ({ status: 'found', executable: path.join(link, 'bin', 'java'), version: 26 }));
			// isAvailable() has its own tests
			stub(CamelLauncherExecutor.prototype, 'isAvailable', async () => true);

			const executor = await CamelExecutorFactory.createExecutor();
			const before = await executor.execute('run', ['route.camel.yaml']);
			// as `brew upgrade` does: the link names the new JDK, and the cleanup removes the old one
			fs.rmSync(link);
			fs.symlinkSync(newJdk, link);
			fs.rmSync(oldJdk, { recursive: true });
			const cachedExecutor = await CamelExecutorFactory.createExecutor();
			const after = await cachedExecutor.execute('run', ['route.camel.yaml']);

			assert.strictEqual(cachedExecutor, executor);
			assert.deepEqual(before.execution.options?.env, { JAVA_HOME: oldJdk });
			assert.deepEqual(after.execution.options?.env, { JAVA_HOME: newJdk });
		} finally {
			fs.rmSync(folder, { recursive: true, force: true });
		}
	});

	test('Should use camel-launcher as default when no type specified', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', undefined, vscode.ConfigurationTarget.Global);
		installMockDownloader();

		const executor = await CamelExecutorFactory.createExecutor();

		assert.instanceOf(executor, CamelLauncherExecutor);
	});

	test('Should check if executor is available', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'jbang', vscode.ConfigurationTarget.Global);

		const executor = await CamelExecutorFactory.createExecutor();
		const isAvailable = await executor.isAvailable();

		assert.isBoolean(isAvailable);
	});

	test('Should enforce minimum Camel Launcher version for test commands on older catalogs', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
		const redHatQuarkus = findCatalog('Camel Quarkus 3.33.0.redhat-00011');
		stub(catalogService, 'getSelectedIntegrationCatalog', async () => redHatQuarkus);
		const downloadedVersions = installMockDownloader();

		const testExecutor = await CamelExecutorFactory.createExecutor('test');
		const runExecutor = await CamelExecutorFactory.createExecutor('run');
		const defaultExecutor = await CamelExecutorFactory.createExecutor();

		assert.equal(testExecutor.getVersion(), MIN_CAMEL_VERSION_FOR_TEST);
		assert.equal(runExecutor.getVersion(), '4.18.4.redhat-00008');
		assert.equal(defaultExecutor.getVersion(), '4.18.4.redhat-00008');
		// the cached executor of the last command asks for its launcher again, to mark it as used
		assert.deepEqual(downloadedVersions, [MIN_CAMEL_VERSION_FOR_TEST, '4.18.4.redhat-00008', '4.18.4.redhat-00008']);
	});

	for (const [catalogVersion, testVersion] of [
		['4.18.4', '4.23.0'],
		['4.22.1.redhat-00021', '4.23.0'],
		['4.22.2', '4.23.0'],
		['4.23.0', '4.23.0'],
		['4.23.0.redhat-00001', '4.23.0.redhat-00001'],
		['4.24.0', '4.24.0'],
	]) {
		test(`Should use Camel Launcher ${testVersion} for test commands of a ${catalogVersion} catalog`, async () => {
			await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
			stub(catalogService, 'getCamelVersionForCLI', () => catalogVersion);
			installMockDownloader();

			const testExecutor = await CamelExecutorFactory.createExecutor('test');
			const runExecutor = await CamelExecutorFactory.createExecutor('run');

			assert.equal(testExecutor.getVersion(), testVersion);
			assert.equal(runExecutor.getVersion(), catalogVersion);
		});
	}

	for (const [catalogVersion, infraVersion] of [
		['4.10.7', MIN_CAMEL_VERSION_FOR_TEST],
		['4.14.9', MIN_CAMEL_VERSION_FOR_TEST],
		['4.14.2.redhat-00006', MIN_CAMEL_VERSION_FOR_TEST],
		['4.16.0', MIN_CAMEL_VERSION_FOR_TEST],
		['4.17.0', '4.17.0'],
		['4.18.4.redhat-00008', MIN_CAMEL_VERSION_FOR_TEST],
		['4.22.1.redhat-00021', MIN_CAMEL_VERSION_FOR_TEST],
		['4.22.2', '4.22.2'],
		['4.24.0.redhat-00001', MIN_CAMEL_VERSION_FOR_TEST],
	]) {
		test(`Should use Camel Launcher ${infraVersion} for infra commands of a ${catalogVersion} catalog`, async () => {
			await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
			stub(catalogService, 'getCamelVersionForCLI', () => catalogVersion);
			installMockDownloader();

			const infraExecutor = await CamelExecutorFactory.createExecutor('infra');
			const runExecutor = await CamelExecutorFactory.createExecutor('run');

			assert.equal(infraExecutor.getVersion(), infraVersion);
			assert.equal(runExecutor.getVersion(), catalogVersion);
		});
	}

	test('Should keep the executor of a newer request when an older test-command creation ends last', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
		const redHatQuarkus = findCatalog('Camel Quarkus 3.33.0.redhat-00011');
		stub(catalogService, 'getSelectedIntegrationCatalog', async () => redHatQuarkus);
		const { downloadStarted, finishDownload } = installPausedMockDownloader(MIN_CAMEL_VERSION_FOR_TEST);

		const pendingTestExecutor = CamelExecutorFactory.createExecutor('test');
		try {
			await downloadStarted;
			const runExecutor = await CamelExecutorFactory.createExecutor();
			assert.equal(runExecutor.getVersion(), '4.18.4.redhat-00008');
		} finally {
			finishDownload();
		}
		const testExecutor = await pendingTestExecutor;

		const nextExecutor = await CamelExecutorFactory.createExecutor();

		assert.instanceOf(testExecutor, CamelLauncherExecutor);
		assert.equal(testExecutor.getVersion(), MIN_CAMEL_VERSION_FOR_TEST);
		assert.equal(nextExecutor.getVersion(), '4.18.4.redhat-00008');
	});

	test('Should keep the executor of the new type when a launcher creation ends after a type switch', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
		const redHatQuarkus = findCatalog('Camel Quarkus 3.33.0.redhat-00011');
		stub(catalogService, 'getSelectedIntegrationCatalog', async () => redHatQuarkus);
		const { downloadStarted, finishDownload } = installPausedMockDownloader('4.18.4.redhat-00008');

		const pendingLauncherExecutor = CamelExecutorFactory.createExecutor();
		try {
			await downloadStarted;
			await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'jbang', vscode.ConfigurationTarget.Global);
			CamelExecutorFactory.resetExecutor();
			const jbangExecutor = await CamelExecutorFactory.createExecutor();
			assert.instanceOf(jbangExecutor, JBangExecutor);
		} finally {
			finishDownload();
		}
		const launcherExecutor = await pendingLauncherExecutor;

		const nextExecutor = await CamelExecutorFactory.createExecutor();

		assert.instanceOf(launcherExecutor, CamelLauncherExecutor);
		assert.instanceOf(nextExecutor, JBangExecutor);
	});

	test('Should reuse the cached executor when nothing overlaps', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
		const redHatQuarkus = findCatalog('Camel Quarkus 3.33.0.redhat-00011');
		stub(catalogService, 'getSelectedIntegrationCatalog', async () => redHatQuarkus);
		const downloadedVersions = installMockDownloader();

		const firstExecutor = await CamelExecutorFactory.createExecutor();
		const secondExecutor = await CamelExecutorFactory.createExecutor();

		assert.strictEqual(secondExecutor, firstExecutor);
		// asked again for the cached launcher, so that it is marked as used
		assert.deepEqual(downloadedVersions, ['4.18.4.redhat-00008', '4.18.4.redhat-00008']);
	});

	test('Should return the cached executor that it marks as used, also when the cache is reset meanwhile', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
		const redHatQuarkus = findCatalog('Camel Quarkus 3.33.0.redhat-00011');
		stub(catalogService, 'getSelectedIntegrationCatalog', async () => redHatQuarkus);
		installMockDownloader();
		const cachedExecutor = await CamelExecutorFactory.createExecutor();
		const { downloadStarted, finishDownload } = installPausedMockDownloader('4.18.4.redhat-00008');

		const nextExecutor = CamelExecutorFactory.createExecutor();
		await downloadStarted;
		CamelExecutorFactory.resetExecutor();
		finishDownload();

		assert.strictEqual(await nextExecutor, cachedExecutor);
	});

	suite('Launcher of the cached executor', () => {
		const version = '4.18.4.redhat-00008';
		let launcherDir: string;

		setup(async () => {
			await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
			const redHatQuarkus = findCatalog('Camel Quarkus 3.33.0.redhat-00011');
			stub(catalogService, 'getSelectedIntegrationCatalog', async () => redHatQuarkus);
			const download = async (_url: string, targetPath: string) => fs.promises.writeFile(targetPath, 'downloaded jar content');
			(CamelExecutorFactory as any).downloader = new CamelLauncherDownloader(undefined, testStoragePath, download);
			launcherDir = path.join(testStoragePath, `camel-launcher-${version}`);
		});

		test('Should mark the launcher of the cached executor as used on each command', async () => {
			await CamelExecutorFactory.createExecutor();
			const longAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
			fs.utimesSync(path.join(launcherDir, 'last-used'), longAgo, longAgo);

			await CamelExecutorFactory.createExecutor();

			assert.isAbove(fs.statSync(path.join(launcherDir, 'last-used')).mtimeMs, longAgo.getTime());
		});

		test('Should download the launcher of the cached executor again when a cleanup removed it', async () => {
			await CamelExecutorFactory.createExecutor();
			fs.rmSync(launcherDir, { recursive: true, force: true });

			await CamelExecutorFactory.createExecutor();

			assert.isTrue(fs.existsSync(path.join(launcherDir, `camel-launcher-${version}.jar`)));
		});
	});
});
