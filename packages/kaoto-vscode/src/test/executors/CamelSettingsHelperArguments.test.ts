import { expect } from 'chai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';
import { CamelCommandAPI } from '../../executors/api/CamelCommandAPI';
import { CamelExecutorFactory } from '../../executors/CamelExecutorFactory';
import { CamelSettingsHelper } from '../../executors/helpers/CamelSettingsHelper';
import { ExecutorConfig } from '../../executors/types/ExecutorConfig';
import { CommandArguments, ExecutorType, RuntimeType } from '../../executors/types/ExecutorTypes';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';
import {
	KAOTO_EXECUTOR_EXPORT_ARGUMENTS_SETTING_ID,
	KAOTO_EXECUTOR_KUBERNETES_RUN_ARGUMENTS_SETTING_ID,
	KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_GLOBAL_SETTING_ID,
	KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID,
	KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID,
	KAOTO_EXECUTOR_RUN_SOURCE_DIR_ARGUMENTS_SETTING_ID,
	KAOTO_EXECUTOR_TYPE_SETTING_ID,
	KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID,
} from '../../constants';
import { initializeKaotoCatalogService, preserveKaotoCatalogServiceInstance } from '../utils/TestSetup';

const RED_HAT_REPOSITORY = 'https://maven.repository.redhat.com/ga/';

suite('CamelSettingsHelper arguments from the catalog and the settings', () => {
	const restores: (() => void)[] = [];
	let catalogService: KaotoCatalogService;
	let restoreCatalogServiceInstance: () => void;
	let helper: CamelSettingsHelper;
	let folder: string;

	const stub = (target: object, key: string, value: unknown) => {
		const original = (target as Record<string, unknown>)[key];
		Object.defineProperty(target, key, { value, configurable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true }));
	};

	const catalog = (runtime: string, version: string): CatalogLibraryEntry => {
		const found = catalogService.getCatalogs().find((entry) => entry.runtime === runtime && entry.version === version);
		if (!found) {
			throw new Error(`No bundled ${runtime} catalog ${version}`);
		}
		return found;
	};

	/** Make the helper resolve this catalog; the given settings override their configured values */
	const select = (selected: CatalogLibraryEntry, settings: Record<string, unknown> = {}) => {
		stub(catalogService, 'getSelectedIntegrationCatalog', async () => selected);
		const originalGetConfiguration = vscode.workspace.getConfiguration;
		stub(vscode.workspace, 'getConfiguration', (section?: string, scope?: vscode.ConfigurationScope | null) => {
			const config = originalGetConfiguration(section, scope);
			return { ...config, get: (key: string, defaultValue?: unknown) => (key in settings ? settings[key] : config.get(key, defaultValue)) };
		});
	};

	const executor = (type: ExecutorType) => ({ [KAOTO_EXECUTOR_TYPE_SETTING_ID]: type });

	/** The executor that runs the command: JBang runs the Camel CLIs of the catalog of the run, whatever its version */
	const jbang: ExecutorConfig = { type: 'jbang', version: '4.18.4' };
	/** The Camel Launcher is one Camel CLI, of its own version */
	const launcher = (version: string): ExecutorConfig => ({ type: 'camel-launcher', version });

	/** Record the commands that Run and Run: Folder execute, with the executor of the given configuration */
	const recordCommands = (executorConfig: () => ExecutorConfig) => {
		const commands: { command: string; args: string[] }[] = [];
		stub(CamelExecutorFactory, 'createExecutor', async () => ({
			getConfig: executorConfig,
			execute: async (command: string, args: CommandArguments) => {
				commands.push({ command, args: args.map((arg) => (typeof arg === 'string' ? arg : arg.value)) });
				return { execution: new vscode.ShellExecution('camel') };
			},
		}));
		return commands;
	};
	const runFile = () => CamelCommandAPI.run(path.join(folder, 'hello.camel.yaml'), folder);
	const runFolder = () => CamelCommandAPI.runSourceDir(folder);
	const onPlatform = (platform: NodeJS.Platform) => stub(process, 'platform', platform);

	suiteSetup(async () => {
		restoreCatalogServiceInstance = preserveKaotoCatalogServiceInstance();
		catalogService = await initializeKaotoCatalogService();
	});

	setup(() => {
		helper = new CamelSettingsHelper();
		folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-settings-helper-'));
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
		fs.rmSync(folder, { recursive: true, force: true });
	});

	suiteTeardown(() => {
		restoreCatalogServiceInstance();
	});

	suite('Quarkus arguments', () => {
		test('pass the Quarkus platform version of a Quarkus catalog', async () => {
			const quarkus = catalog('Quarkus', '3.33.3');
			select(quarkus, executor('jbang'));

			expect(await helper.getQuarkusArguments(jbang)).to.deep.equal([`--quarkus-version=${quarkus.frameworkVersion}`]);
		});

		test('also pass the Red Hat Quarkus group id for a Red Hat Quarkus catalog', async () => {
			const quarkus = catalog('Quarkus', '3.33.0.redhat-00011');
			select(quarkus, executor('jbang'));

			expect(await helper.getQuarkusArguments(jbang)).to.deep.equal([
				`--quarkus-version=${quarkus.frameworkVersion}`,
				'--quarkus-group-id=com.redhat.quarkus.platform',
			]);
		});

		test('leave out what the user already passes', async () => {
			select(catalog('Quarkus', '3.33.0.redhat-00011'), executor('jbang'));

			expect(await helper.getQuarkusArguments(jbang, ['--quarkus-version=3.0.0', '--quarkus-group-id=io.quarkus'])).to.deep.equal([]);
		});

		/**
		 * The Camel CLI from 4.21 to 4.23 asks the Quarkus extension registry for a Quarkus Platform in every command,
		 * whatever the runtime, unless --quarkus-version is set (CAMEL-26673, fixed in 4.24): without the registry the
		 * command fails. The version comes from the Quarkus catalog of the same Camel version, else from the newest one.
		 */
		suite('for another runtime, when the Camel CLI asks the Quarkus registry', () => {
			test('pass the Quarkus platform of the Quarkus catalog of the same Camel version to the Camel Launcher', async () => {
				select(catalog('Main', '4.22.2'), executor('camel-launcher'));

				expect(await helper.getQuarkusArguments(launcher('4.22.2'))).to.deep.equal(['--quarkus-version=3.40.1']);
			});

			test('pass the Red Hat Quarkus platform and group id to a Red Hat Camel Launcher', async () => {
				select(catalog('Main', '4.22.1.redhat-00014'), executor('camel-launcher'));

				expect(await helper.getQuarkusArguments(launcher('4.22.1.redhat-00021'))).to.deep.equal([
					'--quarkus-version=3.40.1.redhat-00004',
					'--quarkus-group-id=com.redhat.quarkus.platform',
				]);
			});

			test('pass the newest Quarkus platform when no Quarkus catalog has the Camel version', async () => {
				select(catalog('Main', '4.23.0'), executor('camel-launcher'));

				expect(await helper.getQuarkusArguments(launcher('4.23.0'))).to.deep.equal(['--quarkus-version=3.40.1']);
			});

			test('pass it for a Spring Boot catalog too', async () => {
				select(catalog('Spring Boot', '4.22.2'), executor('camel-launcher'));

				expect(await helper.getQuarkusArguments(launcher('4.22.2'))).to.deep.equal(['--quarkus-version=3.40.1']);
			});

			test('pass it on JBang, whose Camel CLI asks before it hands a Camel Main run over to the catalog version', async () => {
				select(catalog('Main', '4.18.4'), executor('jbang'));

				expect(await helper.getQuarkusArguments(jbang)).to.deep.equal(['--quarkus-version=3.40.1']);
			});

			test('leave out what the user already passes', async () => {
				select(catalog('Main', '4.22.2'), executor('camel-launcher'));

				expect(await helper.getQuarkusArguments(launcher('4.22.2'), ['--quarkus-version=3.0.0'])).to.deep.equal([]);
			});

			test('pass no Red Hat group id with a community --quarkus-version of the user, as in the workaround of #5303', async () => {
				select(catalog('Main', '4.22.1.redhat-00014'), executor('camel-launcher'));

				expect(await helper.getQuarkusArguments(launcher('4.22.1.redhat-00021'), ['--quarkus-version=3.40.1'])).to.deep.equal([]);
			});

			for (const version of ['4.18.4', '4.24.0']) {
				test(`are empty for a Camel Launcher ${version}, which does not ask`, async () => {
					select(catalog('Main', '4.18.4'), executor('camel-launcher'));

					expect(await helper.getQuarkusArguments(launcher(version))).to.deep.equal([]);
				});
			}

			test('are empty on JBang when its Camel CLI does not ask', async () => {
				select(catalog('Spring Boot', '4.18.5'), executor('jbang'));

				expect(await helper.getQuarkusArguments(jbang)).to.deep.equal([]);
			});

			test('go by the catalog of the folder of camel dependency update, whose Camel CLI JBang runs', async () => {
				select(catalog('Spring Boot', '4.18.5'), executor('jbang'));
				const folderCatalog = catalog('Main', '4.22.2');
				const workspaceCatalog = catalog('Spring Boot', '4.18.5');
				stub(catalogService, 'getSelectedIntegrationCatalog', async (resourceUri?: vscode.Uri) =>
					resourceUri?.fsPath === vscode.Uri.file(folder).fsPath ? folderCatalog : workspaceCatalog,
				);
				const commands = recordCommands(() => jbang);

				await CamelCommandAPI.dependencyUpdate(path.join(folder, 'pom.xml'), path.join(folder, 'hello.camel.yaml'), folder);

				expect(commands[0].args).to.include('--quarkus-version=3.40.1');
			});

			test('are empty and warn when the Quarkus platform of a custom catalog is not a version', async () => {
				const warnings: string[] = [];
				stub(KaotoOutputChannel, 'logWarning', (message: string) => warnings.push(message));
				select(catalog('Main', '4.22.2'), executor('camel-launcher'));
				stub(catalogService, 'getQuarkusPlatformVersionForCamel', () => "3.40.1'$(id)'");

				expect(await helper.getQuarkusArguments(launcher('4.22.2'))).to.deep.equal([]);
				expect(warnings).to.deep.equal([`Passing no Quarkus Platform: "3.40.1'$(id)'" of the catalog is not a version`]);
			});

			test('are empty when the selected custom Quarkus catalog has a platform that is not a version', async () => {
				stub(KaotoOutputChannel, 'logWarning', () => {});
				select({ ...catalog('Quarkus', '3.33.3'), frameworkVersion: "3.33.4'$(id)'" }, executor('jbang'));

				expect(await helper.getQuarkusArguments(jbang)).to.deep.equal([]);
			});

			test('reach the shell as strongly quoted arguments', async () => {
				select(catalog('Main', '4.22.2'), executor('camel-launcher'));
				const rawArgs: CommandArguments[] = [];
				stub(CamelExecutorFactory, 'createExecutor', async () => ({
					getConfig: () => launcher('4.22.2'),
					execute: async (_command: string, args: CommandArguments) => {
						rawArgs.push(args);
						return { execution: new vscode.ShellExecution('camel') };
					},
				}));

				await runFile();
				await CamelCommandAPI.dependencyUpdate(path.join(folder, 'pom.xml'), path.join(folder, 'hello.camel.yaml'), folder);

				const quarkusArgs = rawArgs.map((args) => args.find((arg) => (typeof arg === 'string' ? arg : arg.value).startsWith('--quarkus-version')));
				expect(quarkusArgs).to.deep.equal([
					{ value: '--quarkus-version=3.40.1', quoting: vscode.ShellQuoting.Strong },
					{ value: '--quarkus-version=3.40.1', quoting: vscode.ShellQuoting.Strong },
				]);
			});

			test('are passed to camel dependency update', async () => {
				select(catalog('Main', '4.22.2'), executor('camel-launcher'));
				const commands = recordCommands(() => launcher('4.22.2'));

				await CamelCommandAPI.dependencyUpdate(path.join(folder, 'pom.xml'), path.join(folder, 'hello.camel.yaml'), folder);

				expect(commands.map(({ command }) => command)).to.deep.equal(['dependency']);
				expect(commands[0].args).to.include('--quarkus-version=3.40.1');
			});
		});
	});

	suite('runtime argument', () => {
		test('names the runtime of the selected catalog', async () => {
			select(catalog('Quarkus', '3.33.3'), executor('jbang'));
			await helper.getRunSourceDirArguments(folder);

			expect(helper.getRuntimeArgument()).to.equal('--runtime=quarkus');
		});

		test('is left out when the user already passes a runtime', async () => {
			select(catalog('Quarkus', '3.33.3'), executor('jbang'));
			await helper.getRunSourceDirArguments(folder);

			expect(helper.getRuntimeArgument(['--runtime=spring-boot'])).to.equal('');
		});

		test('is empty before the catalog is resolved', () => {
			expect(helper.getRuntimeArgument()).to.equal('');
		});
	});

	suite('runtime argument of camel run', () => {
		/** The catalog with another version of the Camel CLI of JBang */
		const withCliVersion = (selected: CatalogLibraryEntry, cliVersion: string): CatalogLibraryEntry => ({ ...selected, cliVersion });

		const resolve = async (selected: CatalogLibraryEntry, type: ExecutorType) => {
			select(selected, executor(type));
			await helper.getRunSourceDirArguments(folder);
		};

		test('is camel-main for a Camel Main catalog when all the Camel CLIs of the run are older than 4.23', async () => {
			// the Camel CLI 4.22.2 of JBang hands the run over to Camel 4.18.4
			await resolve(catalog('Main', '4.18.4'), 'jbang');

			expect(helper.getRunRuntimeArgument(jbang)).to.equal('--runtime=camel-main');
		});

		test('is camel-main for a Red Hat Camel Main catalog older than 4.23', async () => {
			await resolve(catalog('Main', '4.18.4.redhat-00007'), 'jbang');

			expect(helper.getRunRuntimeArgument(jbang)).to.equal('--runtime=camel-main');
		});

		test('is jbang for a Camel Main catalog when all the Camel CLIs of the run are 4.23 or later', async () => {
			await resolve(withCliVersion(catalog('Main', '4.23.0'), '4.24.0'), 'jbang');

			expect(helper.getRunRuntimeArgument(jbang)).to.equal('--runtime=jbang');
		});

		test('is left out for a Camel Main catalog when the Camel CLIs of the run are on both sides of 4.23', async () => {
			// the Camel CLI 4.22.2 of JBang hands the run over to Camel 4.23.0
			await resolve(catalog('Main', '4.23.0'), 'jbang');

			expect(helper.getRunRuntimeArgument(jbang)).to.equal('');
		});

		test('goes by the --camel-version of the user', async () => {
			await resolve(catalog('Main', '4.23.0'), 'jbang');

			expect(helper.getRunRuntimeArgument(jbang, ['--camel-version=4.18.4'])).to.equal('--runtime=camel-main');
		});

		test('is left out when the version of a Camel CLI of the run cannot be read', async () => {
			await resolve(catalog('Main', '4.18.4'), 'jbang');

			expect(helper.getRunRuntimeArgument(jbang, ['--camel-version=next'])).to.equal('');
		});

		test('goes by the version of the Camel Launcher', async () => {
			await resolve(catalog('Main', '4.23.0'), 'camel-launcher');
			expect(helper.getRunRuntimeArgument(launcher('4.23.0'))).to.equal('--runtime=jbang');

			helper = new CamelSettingsHelper();
			await resolve(catalog('Main', '4.18.4'), 'camel-launcher');
			expect(helper.getRunRuntimeArgument(launcher('4.18.4'))).to.equal('--runtime=camel-main');
		});

		test('goes by the Camel Launcher that runs the command when the catalog of the run has another version', async () => {
			// the Camel Launcher comes from the catalog of the workspace, and a folder of a multi-root workspace can select
			// another catalog for its files
			await resolve(catalog('Main', '4.23.0'), 'camel-launcher');
			expect(helper.getRunRuntimeArgument(launcher('4.18.4'))).to.equal('--runtime=camel-main');

			helper = new CamelSettingsHelper();
			await resolve(catalog('Main', '4.18.4'), 'camel-launcher');
			expect(helper.getRunRuntimeArgument(launcher('4.23.0'))).to.equal('--runtime=jbang');
		});

		test('stays camel-main in the runtime argument of the other commands', async () => {
			await resolve(catalog('Main', '4.23.0'), 'jbang');

			expect(helper.getRuntimeArgument()).to.equal('--runtime=camel-main');
		});

		test('names the runtime of a Quarkus catalog', async () => {
			await resolve(catalog('Quarkus', '3.33.3'), 'jbang');

			expect(helper.getRunRuntimeArgument(jbang)).to.equal('--runtime=quarkus');
		});

		test('is left out when the user already passes a runtime', async () => {
			for (const selected of [catalog('Main', '4.18.4'), catalog('Quarkus', '3.33.3')]) {
				helper = new CamelSettingsHelper();
				await resolve(selected, 'jbang');

				expect(helper.getRunRuntimeArgument(jbang, ['--runtime=spring-boot'])).to.equal('');
			}
		});

		suite('in the command lines of Run and Run: Folder', () => {
			let commands: { command: string; args: string[] }[];
			let executorConfig: ExecutorConfig;

			setup(() => {
				executorConfig = jbang;
				commands = recordCommands(() => executorConfig);
			});

			const runtimeArguments = () => commands.map(({ args }) => args.filter((arg) => arg.startsWith('--runtime')));

			test('is camel-main for a Camel Main catalog older than 4.23', async () => {
				select(catalog('Main', '4.18.4'), executor('jbang'));
				await runFile();
				await runFolder();

				expect(commands.map(({ command }) => command)).to.deep.equal(['run', 'run']);
				expect(runtimeArguments()).to.deep.equal([['--runtime=camel-main'], ['--runtime=camel-main']]);
			});

			test('is left out for a Camel Main catalog when the Camel CLIs of the run are on both sides of 4.23', async () => {
				select(catalog('Main', '4.23.0'), executor('jbang'));
				await runFile();
				await runFolder();

				expect(commands.map(({ command }) => command)).to.deep.equal(['run', 'run']);
				expect(runtimeArguments()).to.deep.equal([[], []]);
			});

			test('names the runtime of a Quarkus catalog', async () => {
				select(catalog('Quarkus', '3.33.3'), executor('jbang'));
				await runFile();
				await runFolder();

				expect(commands.map(({ command }) => command)).to.deep.equal(['run', 'run']);
				expect(runtimeArguments()).to.deep.equal([['--runtime=quarkus'], ['--runtime=quarkus']]);
			});

			test('goes by the version of the Camel Launcher that runs them', async () => {
				// the Camel Launcher of the catalog of the workspace, older than the catalog of the folder
				select(catalog('Main', '4.23.0'), executor('camel-launcher'));
				executorConfig = launcher('4.18.4');
				await runFile();
				await runFolder();

				expect(commands.map(({ command }) => command)).to.deep.equal(['run', 'run']);
				expect(runtimeArguments()).to.deep.equal([['--runtime=camel-main'], ['--runtime=camel-main']]);
			});
		});
	});

	suite('--skip-plugins argument of camel run', () => {
		let commands: { command: string; args: string[] }[];
		let executorConfig: ExecutorConfig;

		setup(() => {
			onPlatform('linux'); // where --dev is always kept
			executorConfig = jbang;
			commands = recordCommands(() => executorConfig);
		});

		/** Run and Run: Folder with these run arguments in both settings */
		const runWith = async (selected: CatalogLibraryEntry, type: ExecutorType, runArguments: string[]) => {
			select(selected, {
				...executor(type),
				[KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID]: runArguments,
				[KAOTO_EXECUTOR_RUN_SOURCE_DIR_ARGUMENTS_SETTING_ID]: runArguments,
			});
			await runFile();
			await runFolder();
			expect(commands.map(({ command }) => command)).to.deep.equal(['run', 'run']);
		};

		/** Whether each command line has the argument, after checking that the other run arguments are still there */
		const withArgument = (argument: string, kept: string[]) =>
			commands.map(({ args }) => {
				expect(args).to.include.members(['--dev', '--logging-level=info', ...kept]);
				return args.includes(argument);
			});

		const defaults = ['--dev', '--logging-level=info', '--skip-plugins'];

		test('is left out for a Camel Main 4.10 catalog on JBang, whose run is handed over to Camel 4.10', async () => {
			await runWith(catalog('Main', '4.10.7'), 'jbang', defaults);

			expect(withArgument('--skip-plugins', ['--camel-version=4.10.7'])).to.deep.equal([false, false]);
		});

		test('is left out for a Red Hat Camel Main 4.10 catalog on JBang', async () => {
			await runWith(catalog('Main', '4.10.7.redhat-00009'), 'jbang', defaults);

			expect(withArgument('--skip-plugins', ['--camel-version=4.10.7.redhat-00009'])).to.deep.equal([false, false]);
		});

		test('is kept for a Camel Main 4.14 catalog on JBang', async () => {
			await runWith(catalog('Main', '4.14.9'), 'jbang', defaults);

			expect(withArgument('--skip-plugins', ['--camel-version=4.14.9'])).to.deep.equal([true, true]);
		});

		test('is kept for a Camel Spring Boot 4.10 catalog on JBang, whose run stays in the Camel CLI of JBang', async () => {
			await runWith(catalog('Spring Boot', '4.10.7.redhat-00013'), 'jbang', defaults);

			expect(withArgument('--skip-plugins', [])).to.deep.equal([true, true]);
		});

		test('is kept for a Camel Quarkus 3.20 catalog on JBang, whose run stays in the Camel CLI of JBang', async () => {
			await runWith(catalog('Quarkus', '3.20.4'), 'jbang', defaults);

			expect(withArgument('--skip-plugins', [])).to.deep.equal([true, true]);
		});

		test('is left out when the --camel-version of the user is older than 4.14', async () => {
			await runWith(catalog('Main', '4.22.2'), 'jbang', [...defaults, '--camel-version=4.10.7']);

			expect(withArgument('--skip-plugins', ['--camel-version=4.10.7'])).to.deep.equal([false, false]);
		});

		test('is left out when the --camel-version of the user is 4.13, the last version without it', async () => {
			await runWith(catalog('Main', '4.22.2'), 'jbang', [...defaults, '--camel-version=4.13.0']);

			expect(withArgument('--skip-plugins', ['--camel-version=4.13.0'])).to.deep.equal([false, false]);
		});

		test('is kept when the --camel-version of the user replaces an older catalog version', async () => {
			await runWith(catalog('Main', '4.10.7'), 'jbang', [...defaults, '--camel-version=4.18.4']);

			expect(withArgument('--skip-plugins', ['--camel-version=4.18.4'])).to.deep.equal([true, true]);
		});

		test('is left out also when it has a value, as in --skip-plugins=true', async () => {
			await runWith(catalog('Main', '4.22.2'), 'jbang', ['--dev', '--logging-level=info', '--skip-plugins=true', '--camel-version=4.10.7']);

			expect(withArgument('--skip-plugins=true', ['--camel-version=4.10.7'])).to.deep.equal([false, false]);
		});

		test('is kept when the version of a Camel CLI of the run cannot be read', async () => {
			await runWith(catalog('Main', '4.22.2'), 'jbang', [...defaults, '--camel-version=next']);

			expect(withArgument('--skip-plugins', ['--camel-version=next'])).to.deep.equal([true, true]);
		});

		test('goes by the version of the Camel Launcher, not by the catalog of the run', async () => {
			executorConfig = launcher('4.18.4');
			await runWith(catalog('Main', '4.10.7'), 'camel-launcher', defaults);

			expect(withArgument('--skip-plugins', [])).to.deep.equal([true, true]);
		});
	});

	suite('--dev argument of camel run', () => {
		let commands: { command: string; args: string[] }[];
		let warnings: string[];

		setup(() => {
			warnings = [];
			stub(KaotoOutputChannel, 'logWarning', (message: string) => warnings.push(message));
		});

		/** Whether Run and Run: Folder pass the --dev argument, after checking that the other run arguments are still there */
		const isDevPassed = async (
			platform: NodeJS.Platform,
			selected: CatalogLibraryEntry,
			executorConfig: ExecutorConfig,
			{ dev = '--dev', extraArguments = [] }: { dev?: string; extraArguments?: string[] } = {},
		) => {
			const kept = ['--logging-level=info', '--skip-plugins', ...extraArguments];
			onPlatform(platform);
			commands = recordCommands(() => executorConfig);
			select(selected, {
				...executor(executorConfig.type),
				[KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID]: [dev, ...kept],
				[KAOTO_EXECUTOR_RUN_SOURCE_DIR_ARGUMENTS_SETTING_ID]: [dev, ...kept],
			});
			await runFile();
			await runFolder();
			expect(commands.map(({ command }) => command)).to.deep.equal(['run', 'run']);
			return commands.map(({ args }) => {
				expect(args).to.include.members(kept);
				return args.includes(dev);
			});
		};

		for (const [runtime, catalogVersion, launcherVersion] of [
			['Spring Boot', '4.23.0', '4.23.0'],
			['Spring Boot', '4.22.1.redhat-00020', '4.22.1.redhat-00021'],
			['Quarkus', '3.40.0', '4.22.1'],
			['Quarkus', '3.40.0.redhat-00003', '4.22.1.redhat-00021'],
		]) {
			test(`is left out on Windows, and the reason logged, for Camel ${runtime} ${catalogVersion} on its Camel Launcher`, async () => {
				expect(await isDevPassed('win32', catalog(runtime, catalogVersion), launcher(launcherVersion))).to.deep.equal([false, false]);
				expect(warnings).to.have.lengthOf(2);
				expect(warnings[0]).to.include(`Camel ${launcherVersion}`).and.to.include('CAMEL-28391');
			});
		}

		test('is left out from Camel 4.21 on, the first version without the copy of the files', async () => {
			expect(await isDevPassed('win32', catalog('Spring Boot', '4.18.5'), launcher('4.20.0'))).to.deep.equal([true, true]);
			expect(warnings).to.be.empty;
			expect(await isDevPassed('win32', catalog('Spring Boot', '4.18.5'), launcher('4.21.0'))).to.deep.equal([false, false]);
		});

		test('goes by the Camel CLI of JBang, not by the Camel version of the catalog', async () => {
			expect(await isDevPassed('win32', { ...catalog('Quarkus', '3.33.3'), cliVersion: '4.22.2' }, jbang)).to.deep.equal([false, false]);
			expect(await isDevPassed('win32', { ...catalog('Spring Boot', '4.23.0'), cliVersion: '4.18.2' }, jbang)).to.deep.equal([true, true]);
		});

		test('goes by the Camel CLI of JBang also when the user selects the runtime and the Camel version', async () => {
			const main = { ...catalog('Main', '4.22.2'), cliVersion: '4.18.2' };
			const extraArguments = ['--runtime=quarkus', '--camel-version=4.23.0'];
			expect(await isDevPassed('win32', main, jbang, { extraArguments })).to.deep.equal([true, true]);
		});

		for (const runtime of ['camel-quarkus', 'QUARKUS', 'camel-spring-boot', 'spring']) {
			test(`is left out for --runtime=${runtime}, another name that the Camel CLI takes`, async () => {
				const extraArguments = [`--runtime=${runtime}`];
				expect(await isDevPassed('win32', catalog('Main', '4.23.0'), launcher('4.23.0'), { extraArguments })).to.deep.equal([false, false]);
			});
		}

		test('is left out also when it has a value, as in --dev=true', async () => {
			expect(await isDevPassed('win32', catalog('Spring Boot', '4.23.0'), launcher('4.23.0'), { dev: '--dev=true' })).to.deep.equal([false, false]);
		});

		test('goes by the --runtime of the user, not by the runtime of the catalog', async () => {
			const main = catalog('Main', '4.23.0');
			expect(await isDevPassed('win32', main, launcher('4.23.0'), { extraArguments: ['--runtime=quarkus'] })).to.deep.equal([false, false]);
			const springBoot = catalog('Spring Boot', '4.23.0');
			expect(await isDevPassed('win32', springBoot, launcher('4.23.0'), { extraArguments: ['--runtime=jbang'] })).to.deep.equal([true, true]);
		});

		test('is kept on Windows for Camel Main, which exports no project', async () => {
			expect(await isDevPassed('win32', catalog('Main', '4.23.0'), launcher('4.23.0'))).to.deep.equal([true, true]);
			expect(warnings).to.be.empty;
		});

		test('is kept when the version of the Camel CLI cannot be read', async () => {
			expect(await isDevPassed('win32', catalog('Spring Boot', '4.23.0'), launcher('next'))).to.deep.equal([true, true]);
		});

		for (const platform of ['linux', 'darwin'] as const) {
			test(`is kept on ${platform}`, async () => {
				expect(await isDevPassed(platform, catalog('Spring Boot', '4.23.0'), launcher('4.23.0'))).to.deep.equal([true, true]);
				expect(await isDevPassed(platform, catalog('Quarkus', '3.40.0'), launcher('4.22.1'))).to.deep.equal([true, true]);
				expect(warnings).to.be.empty;
			});
		}
	});

	suite('--camel-version argument of the user', () => {
		let warnings: string[];
		let notifications: string[];

		setup(() => {
			warnings = [];
			notifications = [];
			stub(KaotoOutputChannel, 'logWarning', (message: string) => warnings.push(message));
			stub(vscode.window, 'showInformationMessage', async (message: string) => notifications.push(message));
		});

		const integration = () => path.join(folder, 'hello.camel.yaml');
		const exportProject = (kubernetes: boolean) =>
			CamelCommandAPI.export(integration(), 'com.acme:hello:1.0', RuntimeType.MAIN, path.join(folder, 'project'), folder, kubernetes);

		/** The arguments that the command executes, with these arguments in its setting */
		const getExecutedArguments = async (setting: string, execute: () => Promise<unknown>, executorConfig: ExecutorConfig, userArgs: string[]) => {
			const commands = recordCommands(() => executorConfig);
			select(catalog('Main', '4.22.2'), { ...executor(executorConfig.type), [setting]: userArgs });
			await execute();
			expect(commands).to.have.lengthOf(1);
			return commands[0].args;
		};

		for (const [command, setting, execute] of [
			['Run', KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID, () => runFile()],
			['Run: Folder', KAOTO_EXECUTOR_RUN_SOURCE_DIR_ARGUMENTS_SETTING_ID, () => runFolder()],
			['Export', KAOTO_EXECUTOR_EXPORT_ARGUMENTS_SETTING_ID, () => exportProject(false)],
			['Export for Kubernetes', KAOTO_EXECUTOR_EXPORT_ARGUMENTS_SETTING_ID, () => exportProject(true)],
			['Deploy', KAOTO_EXECUTOR_KUBERNETES_RUN_ARGUMENTS_SETTING_ID, () => CamelCommandAPI.kubernetesRun(integration(), folder)],
		] as const) {
			for (const camelVersion of [['--camel-version=4.22.1'], ['--camel-version', '4.22.1']]) {
				const userArgs = ['--verbose', ...camelVersion, '--logging-level=info'];

				test(`is left out of ${command} with the Camel Launcher, and the reason logged: ${camelVersion.join(' ')}`, async () => {
					const args = await getExecutedArguments(setting, execute, launcher('4.22.2'), userArgs);

					expect(args.filter((arg) => arg.includes('camel-version') || arg === '4.22.1')).to.deep.equal([]);
					expect(args.join(' ')).to.include('--verbose --logging-level=info');
					expect(warnings).to.have.lengthOf(1);
					expect(warnings[0]).to.include('--camel-version').and.to.include('4.22.2').and.to.include('runtime catalog');
					expect(notifications.join()).to.not.include('camel-version');
				});

				test(`is passed to ${command} with JBang: ${camelVersion.join(' ')}`, async () => {
					const args = await getExecutedArguments(setting, execute, jbang, userArgs);

					expect(args.join(' ')).to.include(userArgs.join(' '));
					expect(args.filter((arg) => arg.startsWith('--camel-version'))).to.have.lengthOf(1);
					expect(warnings).to.be.empty;
				});
			}
		}

		test('logs nothing with the Camel Launcher when the user does not pass it', async () => {
			const args = await getExecutedArguments(KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID, runFile, launcher('4.22.2'), ['--verbose']);

			expect(args).to.include('--verbose');
			expect(warnings).to.be.empty;
		});
	});

	suite('Camel version argument', () => {
		test('passes the catalog version for Camel Main with JBang', async () => {
			select(catalog('Main', '4.18.4'), executor('jbang'));

			expect(await helper.getCamelVersionArgument()).to.equal('--camel-version=4.18.4');
		});

		for (const [description, runtime, version, executorType] of [
			['with the Camel Launcher, which brings its own version', 'Main', '4.18.4', 'camel-launcher'],
			['for Quarkus, which gets the version as a system property', 'Quarkus', '3.33.3', 'jbang'],
		] as const) {
			test(`is left out ${description}`, async () => {
				select(catalog(runtime, version), executor(executorType));

				expect(await helper.getCamelVersionArgument()).to.equal('');
			});
		}
	});

	suite('Red Hat Maven repository argument', () => {
		const MIRROR = 'https://mirror.example.com/maven/';
		/**
		 * The settings that a leftover `kaoto.executor.redHatMavenRepository.global` line, the old name of the global option,
		 * gives: VS Code reads it as the value of `kaoto.executor.redHatMavenRepository`. The tests write that value, because
		 * VS Code lets an extension write only the settings it contributes.
		 */
		const LEFTOVER_GLOBAL_OPTION = { global: true };
		const written: [string, vscode.ConfigurationTarget][] = [];
		let warnings: string[];

		/**
		 * Write a setting to a settings file, as a user does. VS Code builds all the settings from the files as one tree, so a
		 * setting that clashes with another one shows here, while stubbed settings hide it.
		 */
		const write = async (setting: string, value: unknown, target = vscode.ConfigurationTarget.Global) => {
			written.push([setting, target]);
			await vscode.workspace.getConfiguration().update(setting, value, target);
		};

		setup(() => {
			warnings = [];
			stub(KaotoOutputChannel, 'logWarning', (message: string) => warnings.push(message));
		});

		teardown(async () => {
			while (written.length > 0) {
				const [setting, target] = written.pop()!;
				await vscode.workspace.getConfiguration().update(setting, undefined, target);
			}
		});

		test('passes only the Red Hat repository for a Red Hat catalog by default', async () => {
			select(catalog('Main', '4.18.4.redhat-00007'));

			expect(await helper.getRedHatMavenRepositoryArgument()).to.equal(`--repos=${RED_HAT_REPOSITORY}`);
		});

		test('adds the Red Hat repository to the repositories of the Camel configuration when the global option is on', async () => {
			await write(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_GLOBAL_SETTING_ID, true);
			select(catalog('Main', '4.18.4.redhat-00007'));

			expect(await helper.getRedHatMavenRepositoryArgument()).to.equal(`--repos=#repos,${RED_HAT_REPOSITORY}`);
		});

		test('passes only the Red Hat repository when the global option is off', async () => {
			await write(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_GLOBAL_SETTING_ID, false);
			select(catalog('Main', '4.18.4.redhat-00007'));

			expect(await helper.getRedHatMavenRepositoryArgument()).to.equal(`--repos=${RED_HAT_REPOSITORY}`);
		});

		test('passes the Red Hat repository when a leftover line of the old global option hides it', async () => {
			await write(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID, LEFTOVER_GLOBAL_OPTION);
			select(catalog('Main', '4.18.4.redhat-00007'));

			expect(await helper.getRedHatMavenRepositoryArgument()).to.equal(`--repos=${RED_HAT_REPOSITORY}`);
			expect(warnings).to.have.lengthOf(1);
			expect(warnings[0])
				.to.include('kaoto.executor.redHatMavenRepository.global')
				.and.include(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_GLOBAL_SETTING_ID);
		});

		test('takes the Red Hat repository from the most specific settings file that sets one', async () => {
			await write(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID, MIRROR);
			await write(KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID, LEFTOVER_GLOBAL_OPTION, vscode.ConfigurationTarget.Workspace);
			select(catalog('Main', '4.18.4.redhat-00007'));

			expect(await helper.getRedHatMavenRepositoryArgument()).to.equal(`--repos=${MIRROR}`);
		});

		test('is left out when no Red Hat repository is configured', async () => {
			select(catalog('Main', '4.18.4.redhat-00007'), { [KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID]: '' });

			expect(await helper.getRedHatMavenRepositoryArgument()).to.equal('');
		});

		test('is left out for a community catalog', async () => {
			select(catalog('Main', '4.18.4'));

			expect(await helper.getRedHatMavenRepositoryArgument()).to.equal('');
		});
	});

	suite('port argument', () => {
		for (const [description, version, expected] of [
			['the HTTP port before Camel 4.14', '4.10.7', '--port=8081'],
			['the management port from Camel 4.14 on', '4.14.9', '--management-port=8081'],
		] as const) {
			test(`uses ${description}`, async () => {
				select(catalog('Main', version), executor('jbang'));
				await helper.getRunSourceDirArguments(folder);

				expect(helper.getPortArgument(8081).argument).to.equal(expected);
			});
		}

		for (const unreadableVersion of ['next', '4.10.7.redhat-00009-0001']) {
			test(`uses the management port when the Camel version cannot be read (${unreadableVersion})`, async () => {
				select({ ...catalog('Main', '4.14.9'), version: unreadableVersion, camelCatalogVersion: undefined }, executor('jbang'));
				await helper.getRunSourceDirArguments(folder);

				expect(helper.getPortArgument(8081).argument).to.equal('--management-port=8081');
			});
		}

		test('defaults to port 8080', () => {
			expect(helper.getPortArgument().resolvedPort).to.equal(8080);
		});
	});

	suite('run arguments', () => {
		const testFile = () => path.join(folder, 'route.camel.yaml');

		test('pass the Kubernetes run arguments of the settings', async () => {
			select(catalog('Main', '4.18.4'), { [KAOTO_EXECUTOR_KUBERNETES_RUN_ARGUMENTS_SETTING_ID]: ['--cluster-type=kind', '--dev'] });

			const { args, conflicts } = await helper.getKubernetesRunArguments(folder);

			expect(args).to.deep.equal(['--cluster-type=kind', '--dev']);
			expect(conflicts).to.deep.equal([]);
		});

		test('resolve the local Kamelet folders of the run arguments against the working folder', async () => {
			select(catalog('Main', '4.18.4'), {
				[KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID]: ['--local-kamelet-dir=kamelets, shared/kamelets'],
				[KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID]: ['ignored'],
			});

			const { args } = await helper.getRunArguments(testFile(), folder);

			expect(args).to.include(`--local-kamelet-dir=${path.join(folder, 'kamelets')},${path.join(folder, 'shared', 'kamelets')}`);
			expect(args.filter((arg) => arg.startsWith('--local-kamelet-dir'))).to.have.lengthOf(1);
		});

		test('add the local Kamelet folders of the settings when the run arguments have none', async () => {
			select(catalog('Main', '4.18.4'), {
				[KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID]: ['--dev'],
				[KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID]: ['kamelets'],
			});

			const { args } = await helper.getRunArguments(testFile(), folder);

			expect(args).to.include(`--local-kamelet-dir=${path.join(folder, 'kamelets')}`);
		});

		test('add no local Kamelet folder when the settings have none', async () => {
			select(catalog('Main', '4.18.4'), { [KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID]: ['--dev'], [KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID]: [] });

			const { args } = await helper.getRunArguments(testFile(), folder);

			expect(args.some((arg) => arg.startsWith('--local-kamelet-dir'))).to.equal(false);
		});

		for (const [description, files, kept] of [
			['drop the *.xsl pattern when the folder has no XSL file', [], false],
			['keep the *.xsl pattern when the folder has an XSL file', ['transform.xsl'], true],
		] as const) {
			test(description, async () => {
				for (const file of files) {
					fs.writeFileSync(path.join(folder, file), '<xsl:stylesheet/>');
				}
				select(catalog('Main', '4.18.4'), {
					[KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID]: ['--dev', '*.xsl'],
					[KAOTO_LOCAL_KAMELET_DIRECTORIES_SETTING_ID]: [],
				});

				const { args } = await helper.getRunArguments(testFile(), folder);

				expect(args.includes('*.xsl')).to.equal(kept);
			});
		}
	});

	suite('conflict warnings', () => {
		let messages: string[];
		let answer: string | undefined;
		let shownOutput: boolean;

		setup(() => {
			messages = [];
			answer = undefined;
			shownOutput = false;
			stub(vscode.window, 'showInformationMessage', async (message: string) => {
				messages.push(message);
				return answer;
			});
			stub(KaotoOutputChannel.getInstance(), 'show', () => {
				shownOutput = true;
			});
		});

		const conflict = { argument: 'console', codeValue: '(flag)', userValue: '(flag)', context: 'run' };

		test('say nothing without conflicts', async () => {
			await helper.showConflictWarnings([]);

			expect(messages).to.deep.equal([]);
		});

		test('report the number of overridden arguments', async () => {
			await helper.showConflictWarnings([conflict, { ...conflict, argument: 'port' }]);

			expect(messages).to.deep.equal(['Camel: 2 argument(s) overridden by user settings. Check output for details.']);
			expect(shownOutput).to.equal(false);
		});

		test('show the output on request', async () => {
			answer = 'View Output';

			await helper.showConflictWarnings([conflict]);

			expect(shownOutput).to.equal(true);
		});
	});
});
