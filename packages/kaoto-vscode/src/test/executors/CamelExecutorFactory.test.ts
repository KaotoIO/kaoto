import { assert } from 'chai';
import * as vscode from 'vscode';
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

	test('Should use jbang as default when no type specified', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', undefined, vscode.ConfigurationTarget.Global);

		const executor = await CamelExecutorFactory.createExecutor();

		assert.instanceOf(executor, JBangExecutor);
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
		assert.deepEqual(downloadedVersions, [MIN_CAMEL_VERSION_FOR_TEST, '4.18.4.redhat-00008']);
	});

	test('Should keep Red Hat Camel Launcher version for test commands when it already meets minimum', async () => {
		await vscode.workspace.getConfiguration().update('kaoto.executor.type', 'camel-launcher', vscode.ConfigurationTarget.Global);
		const newerRedHatQuarkus = findCatalog('Camel Quarkus 3.40.0.redhat-00003');
		stub(catalogService, 'getSelectedIntegrationCatalog', async () => newerRedHatQuarkus);
		const downloadedVersions = installMockDownloader();

		const testExecutor = await CamelExecutorFactory.createExecutor('test');

		assert.equal(testExecutor.getVersion(), '4.22.1.redhat-00021');
		assert.deepEqual(downloadedVersions, ['4.22.1.redhat-00021']);
	});
});
