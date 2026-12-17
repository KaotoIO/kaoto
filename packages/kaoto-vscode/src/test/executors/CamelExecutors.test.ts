import { assert } from 'chai';
import { JBangExecutor } from '../../executors/JBangExecutor';
import { CamelLauncherExecutor } from '../../executors/CamelLauncherExecutor';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { initializeKaotoCatalogService } from '../utils/TestSetup';
import { SPRING_BOOT_CATALOGS } from '../utils/SpringBootCatalogs';
import { getRuntimeSystemProperties } from '../../executors/helpers/RuntimeSystemProperties';
import { COMMUNITY_QUARKUS_CATALOG, RED_HAT_QUARKUS_CATALOG, RED_HAT_QUARKUS_SYSTEM_PROPERTIES } from '../utils/QuarkusCatalogs';
import { ShellQuotedString, ShellQuoting } from 'vscode';

suite('Executor Implementation Tests', () => {
	suite('Runtime system properties', () => {
		let catalogService: KaotoCatalogService;

		suiteSetup(async () => {
			catalogService = await initializeKaotoCatalogService();
		});

		test('Should pass the Red Hat Quarkus platform and registry of a Red Hat Quarkus catalog', () => {
			const properties = getRuntimeSystemProperties(catalogService, RED_HAT_QUARKUS_CATALOG).map((property) => property.value);

			assert.deepEqual(properties, RED_HAT_QUARKUS_SYSTEM_PROPERTIES);
		});

		test('Should pass only the Quarkus platform version of a community Quarkus catalog', () => {
			const properties = getRuntimeSystemProperties(catalogService, COMMUNITY_QUARKUS_CATALOG).map((property) => property.value);

			assert.deepEqual(properties, ['-Dcamel.jbang.quarkusVersion=3.33.4']);
		});

		test('Should pass nothing without a catalog', () => {
			assert.deepEqual(getRuntimeSystemProperties(catalogService, undefined), []);
		});
	});

	suite('JBangExecutor Tests', () => {
		let executor: JBangExecutor;

		setup(() => {
			executor = new JBangExecutor({
				type: 'jbang',
				version: '4.18.0',
			});
		});

		suite('enforceMinVersion', () => {
			test('returns version when already above minimum', () => {
				assert.equal(JBangExecutor.enforceMinVersion('4.22.1', '4.22.0'), '4.22.1');
				assert.equal(JBangExecutor.enforceMinVersion('4.23.0', '4.22.0'), '4.23.0');
				assert.equal(JBangExecutor.enforceMinVersion('5.0.0', '4.22.0'), '5.0.0');
			});

			test('returns version when equal to minimum', () => {
				assert.equal(JBangExecutor.enforceMinVersion('4.22.0', '4.22.0'), '4.22.0');
			});

			test('returns minVersion when version is below minimum', () => {
				assert.equal(JBangExecutor.enforceMinVersion('4.20.0', '4.22.0'), '4.22.0');
				assert.equal(JBangExecutor.enforceMinVersion('4.21.0', '4.22.0'), '4.22.0');
				assert.equal(JBangExecutor.enforceMinVersion('3.99.9', '4.22.0'), '4.22.0');
			});

			test('treats non-numeric segments (e.g. redhat builds) as invalid — always replaced with minVersion', () => {
				// below minimum prefix with non-numeric suffix
				assert.equal(JBangExecutor.enforceMinVersion('4.20.0.redhat-00019', '4.22.0'), '4.22.0');
				assert.equal(JBangExecutor.enforceMinVersion('4.18.1.redhat-00019', '4.22.0'), '4.22.0');
				// equal-to-minimum prefix with non-numeric suffix — still replaced
				assert.equal(JBangExecutor.enforceMinVersion('4.22.0.redhat-00019', '4.22.0'), '4.22.0');
				// above-minimum prefix with non-numeric suffix — still replaced
				assert.equal(JBangExecutor.enforceMinVersion('5.0.0.redhat-00019', '4.22.0'), '4.22.0');
			});
		});

		suite('Spring Boot system properties', () => {
			let catalogService: KaotoCatalogService;

			suiteSetup(async () => {
				catalogService = await initializeKaotoCatalogService();
			});

			for (const { name, catalog, camelSpringBootVersion } of SPRING_BOOT_CATALOGS) {
				test(`Should pass the Camel Spring Boot version of ${name}`, () => {
					const properties = getRuntimeSystemProperties(catalogService, catalog).map((property) => property.value);

					assert.deepEqual(properties, [
						`-Dcamel.jbang.camelSpringBootVersion=${camelSpringBootVersion}`,
						`-Dcamel.jbang.springBootVersion=${catalog.frameworkVersion}`,
					]);
				});
			}
		});

		test('Should have correct configuration', () => {
			const config = executor.getConfig();
			assert.equal(config.type, 'jbang');
			assert.equal(config.version, '4.18.0');
		});

		test('Should get version from config', () => {
			assert.equal(executor.getVersion(), '4.18.0');
		});

		test('Should check availability', async () => {
			// This will check if jbang is actually installed
			const isAvailable = await executor.isAvailable();

			// We can't assert true/false as it depends on the environment
			// Just verify it returns a boolean
			assert.isBoolean(isAvailable);
		});

		test('Should execute run command', async () => {
			try {
				const result = await executor.execute('run', ['/path/to/file.yaml', '--console'], {
					cwd: '/workspace',
				});

				// Should return a CommandResult with execution
				assert.isDefined(result.execution);
			} catch (error) {
				// Expected if jbang is not available
				assert.include((error as Error).message, 'not available');
			}
		});

		test('Should execute export command', async () => {
			try {
				const result = await executor.execute('export', ['--runtime=quarkus'], {
					cwd: '/workspace',
				});

				// Should return a CommandResult with execution
				assert.isDefined(result.execution);
			} catch (error) {
				// Expected if jbang is not available
				assert.include((error as Error).message, 'not available');
			}
		});

		test('Should execute init command', async () => {
			try {
				const result = await executor.execute('init', ['com.example:my-app:1.0.0'], {
					cwd: '/workspace',
				});

				// Should return a CommandResult with execution
				assert.isDefined(result.execution);
			} catch (error) {
				// Expected if jbang is not available
				assert.include((error as Error).message, 'not available');
			}
		});
	});

	suite('CamelLauncherExecutor Tests', () => {
		let executor: CamelLauncherExecutor;
		let testDir: string;
		let testLauncherPath: string;

		setup(() => {
			// Create a mock launcher executable for testing
			testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-test-launcher-'));

			testLauncherPath = path.join(testDir, process.platform === 'win32' ? 'camel.cmd' : 'camel');
			fs.writeFileSync(testLauncherPath, '#!/bin/bash\necho "test"');

			if (process.platform !== 'win32') {
				fs.chmodSync(testLauncherPath, 0o755);
			}

			executor = new CamelLauncherExecutor(
				{
					type: 'camel-launcher',
					version: '4.18.0',
				},
				testLauncherPath,
				'java',
			);
		});

		teardown(() => {
			// Cleanup test launcher
			fs.rmSync(testDir, { recursive: true, force: true });
		});

		test('Should have correct configuration', () => {
			const config = executor.getConfig();
			assert.equal(config.type, 'camel-launcher');
			assert.equal(config.version, '4.18.0');
		});

		test('Should get version from config', () => {
			assert.equal(executor.getVersion(), '4.18.0');
		});

		test('Should be available when launcher path exists', async () => {
			const isAvailable = await executor.isAvailable();

			// Should be available since we created the file
			assert.isTrue(isAvailable);
		});

		test('Should not be available when its Java cannot run', async () => {
			const executorWithMissingJava = new CamelLauncherExecutor(
				{
					type: 'camel-launcher',
					version: '4.18.0',
				},
				testLauncherPath,
				path.join(testDir, 'missing jdk', 'bin', 'java'),
			);

			assert.isFalse(await executorWithMissingJava.isAvailable());
		});

		test('Should not be available when launcher path does not exist', async () => {
			const nonExistentExecutor = new CamelLauncherExecutor(
				{
					type: 'camel-launcher',
					version: '4.18.0',
				},
				'/non/existent/path/camel',
				'java',
			);

			const isAvailable = await nonExistentExecutor.isAvailable();

			// Should not be available
			assert.isFalse(isAvailable);
		});

		test('Should quote its Java strongly, so that a shell keeps the backslashes of a Windows path', async () => {
			await initializeKaotoCatalogService();
			const javaExecutable = String.raw`C:\jdk-21\bin\java.exe`;
			const executorWithWindowsJava = new CamelLauncherExecutor({ type: 'camel-launcher', version: '4.18.0' }, testLauncherPath, javaExecutable);
			// that Java does not exist here; isAvailable() has its own tests
			executorWithWindowsJava.isAvailable = async () => true;

			const result = await executorWithWindowsJava.execute('run', ['route.camel.yaml']);

			assert.deepEqual(result.execution.command, { value: javaExecutable, quoting: ShellQuoting.Strong });
		});

		test('Should give its tasks the JDK folder of its Java as JAVA_HOME, for the Maven wrapper that the Camel CLI starts in them', async () => {
			await initializeKaotoCatalogService();
			const jdk = path.join(fs.realpathSync(testDir), 'jdk 21');
			fs.mkdirSync(path.join(jdk, 'bin'), { recursive: true });
			fs.writeFileSync(path.join(jdk, 'release'), 'JAVA_VERSION="21"\n');
			fs.writeFileSync(path.join(jdk, 'bin', 'java'), '#!/bin/sh\n', { mode: 0o755 });
			fs.writeFileSync(path.join(jdk, 'bin', 'javac'), '#!/bin/sh\n', { mode: 0o755 });
			const executorOnJdk = new CamelLauncherExecutor({ type: 'camel-launcher', version: '4.23.0' }, testLauncherPath, path.join(jdk, 'bin', 'java'));
			// isAvailable() has its own tests
			executorOnJdk.isAvailable = async () => true;

			const result = await executorOnJdk.execute('run', ['route.camel.yaml']);

			// the task shells of Windows keep the PATH of VS Code
			assert.deepEqual(result.execution.options?.env, process.platform === 'win32' ? undefined : { JAVA_HOME: jdk });
		});

		test('Should keep the environment of VS Code for the tasks of java of the PATH', async () => {
			await initializeKaotoCatalogService();
			executor.isAvailable = async () => true;

			const result = await executor.execute('run', ['route.camel.yaml']);

			assert.isUndefined(result.execution.options?.env);
		});

		suite('Runtime system properties', () => {
			let catalogService: KaotoCatalogService;
			let getSelectedIntegrationCatalog: KaotoCatalogService['getSelectedIntegrationCatalog'];

			suiteSetup(async () => {
				catalogService = await initializeKaotoCatalogService();
				getSelectedIntegrationCatalog = catalogService.getSelectedIntegrationCatalog;
			});

			teardown(() => {
				catalogService.getSelectedIntegrationCatalog = getSelectedIntegrationCatalog;
			});

			const argValues = (args: (string | ShellQuotedString)[] | undefined) => (args ?? []).map((arg) => (typeof arg === 'string' ? arg : arg.value));

			test('Should pass the Quarkus platform of a Red Hat Quarkus catalog to java before -jar', async () => {
				catalogService.getSelectedIntegrationCatalog = async () => RED_HAT_QUARKUS_CATALOG;

				const result = await executor.execute('run', ['/path/to/file.yaml'], { cwd: '/workspace' });

				const args = argValues(result.execution.args);
				assert.deepEqual(args.slice(0, RED_HAT_QUARKUS_SYSTEM_PROPERTIES.length + 2), [...RED_HAT_QUARKUS_SYSTEM_PROPERTIES, '-jar', testLauncherPath]);
			});

			test('Should pass the Spring Boot versions of a Spring Boot catalog to java before -jar', async () => {
				const { catalog, camelSpringBootVersion } = SPRING_BOOT_CATALOGS[0];
				catalogService.getSelectedIntegrationCatalog = async () => catalog;

				const result = await executor.execute('export', ['--runtime=spring-boot'], { cwd: '/workspace' });

				const args = argValues(result.execution.args);
				assert.deepEqual(args.slice(0, 4), [
					`-Dcamel.jbang.camelSpringBootVersion=${camelSpringBootVersion}`,
					`-Dcamel.jbang.springBootVersion=${catalog.frameworkVersion}`,
					'-jar',
					testLauncherPath,
				]);
			});
		});

		test('Should execute run command', async () => {
			const result = await executor.execute('run', ['/path/to/file.yaml', '--console'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should execute export command', async () => {
			const result = await executor.execute('export', ['--runtime=quarkus'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should execute kubernetes command', async () => {
			const result = await executor.execute('kubernetes', ['run', '/path/to/file.yaml'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should execute init command', async () => {
			const result = await executor.execute('init', ['com.example:my-app:1.0.0'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should execute bind command', async () => {
			const result = await executor.execute('bind', ['source', 'sink', '--output=pipe.yaml'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should execute stop command', async () => {
			const result = await executor.execute('stop', ['my-route'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should execute dependency command', async () => {
			const result = await executor.execute('dependency', ['update', '/path/to/file.yaml'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should execute cmd command', async () => {
			const result = await executor.execute('cmd', ['route-start', 'my-route'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should execute plugin command', async () => {
			const result = await executor.execute('plugin', ['add', 'my-plugin'], {
				cwd: '/workspace',
			});

			// Should return a CommandResult with execution
			assert.isDefined(result.execution);
		});

		test('Should throw error when executor is not available', async () => {
			const nonExistentExecutor = new CamelLauncherExecutor(
				{
					type: 'camel-launcher',
					version: '4.18.0',
				},
				'/non/existent/path/camel',
				'java',
			);

			try {
				await nonExistentExecutor.execute('run', ['/path/to/file.yaml']);
				assert.fail('Should have thrown an error');
			} catch (error) {
				assert.include((error as Error).message, 'not available');
			}
		});
	});
});
