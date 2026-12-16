/**
 * Copyright 2026 Red Hat, Inc. and/or its affiliates.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *        http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { assert } from 'chai';
import childProcess from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import * as vscode from 'vscode';
import { ExecutorRegistrar } from '../../../extension/registrars/ExecutorRegistrar';
import { KaotoOutputChannel } from '../../../extension/KaotoOutputChannel';
import { KaotoCatalogService } from '../../../services/KaotoCatalogService';
import { JavaLookup, JavaVersionChecker } from '../../../utils/JavaVersionChecker';

suite('ExecutorRegistrar - checkCamelLauncherPlugins', () => {
	const javaExecutable = 'C:\\Program Files\\Java\\jdk-21\\bin\\java.exe';
	const launcherJarPath = 'C:\\Users\\R&D %USERNAME% $HOME\\camel-launcher-4.18.5.jar';
	const pluginGetCommand = [javaExecutable, '-jar', launcherJarPath, 'plugin', 'get'];
	const pluginAddCommand = [javaExecutable, '-jar', launcherJarPath, 'plugin', 'add', 'kubernetes'];
	const tableHeader = ' NAME        COMMAND     DEPENDENCY                                      DESCRIPTION                          ';
	const kubernetesRow = ' kubernetes  kubernetes  org.apache.camel:camel-jbang-plugin-kubernetes  Run Camel applications on Kubernetes ';
	const restores: (() => void)[] = [];

	let executedCommands: string[][];
	let warnings: string[];
	let errorLogs: string[];
	let runPluginGet: () => string;
	let runPluginAdd: () => string;

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	function failWith(message: string): () => string {
		return () => {
			throw new Error(message);
		};
	}

	async function checkPlugins(): Promise<void> {
		const registrar = new ExecutorRegistrar({} as vscode.ExtensionContext, undefined, {} as KaotoCatalogService);
		await registrar.checkCamelLauncherPlugins(javaExecutable, launcherJarPath);
	}

	setup(() => {
		executedCommands = [];
		warnings = [];
		errorLogs = [];
		runPluginGet = () => '';
		runPluginAdd = () => '';

		const execFile = {
			[promisify.custom]: async (file: string, args: string[]) => {
				executedCommands.push([file, ...args]);
				return { stdout: args.includes('get') ? runPluginGet() : runPluginAdd(), stderr: '' };
			},
		};
		stub(
			childProcess,
			'execFile',
			Object.assign(() => {}, execFile),
		);
		stub(vscode.window, 'showWarningMessage', async (message: string) => {
			warnings.push(message);
		});
		stub(KaotoOutputChannel, 'logError', (message: string) => {
			errorLogs.push(message);
		});
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	test('Should add the kubernetes plugin when no plugin is registered', async () => {
		await checkPlugins();

		assert.deepEqual(executedCommands, [pluginGetCommand, pluginAddCommand]);
		assert.isEmpty(warnings);
	});

	test('Should add the kubernetes plugin when only the row of another plugin mentions it', async () => {
		runPluginGet = () =>
			[tableHeader, ' deploy      deploy      com.example:kubernetes-deploy                   Deploy to kubernetes clusters', ''].join('\r\n');

		await checkPlugins();

		assert.deepEqual(executedCommands, [pluginGetCommand, pluginAddCommand]);
	});

	for (const lineBreak of ['\r\n', '\n']) {
		test(`Should not add the kubernetes plugin when it is registered, with ${JSON.stringify(lineBreak)} line breaks`, async () => {
			runPluginGet = () => ['Installed plugins:', '', tableHeader, kubernetesRow, ''].join(lineBreak);

			await checkPlugins();

			assert.deepEqual(executedCommands, [pluginGetCommand]);
		});
	}

	test('Should add the kubernetes plugin when the check fails, as for JBang', async () => {
		runPluginGet = failWith('check failed');

		await checkPlugins();

		assert.deepEqual(executedCommands, [pluginGetCommand, pluginAddCommand]);
		assert.deepEqual(errorLogs, ['Failed to list the Camel Launcher plugins: check failed']);
		assert.isEmpty(warnings);
	});

	test('Should warn and not throw when the plugin cannot be added', async () => {
		runPluginAdd = failWith('add failed');

		await checkPlugins();

		const message = 'Failed to add Camel Launcher kubernetes plugin: add failed';
		assert.deepEqual(errorLogs, [message]);
		assert.deepEqual(warnings, [message]);
	});
});

suite('ExecutorRegistrar - checkToolOnPath', () => {
	const toolName = 'Test tool';
	const installUrl = 'https://example.com/test-tool/installation';
	const missingPrompt = /^Test tool is missing on a system PATH/;
	const notInstalledWarning = /^Test tool is not installed/;
	const restores: (() => void)[] = [];

	let selection: string | undefined;
	let replaceOnPrompt: boolean;
	let latest: boolean;
	let warnings: string[];
	let openedUrls: string[];

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	async function checkTool(): Promise<boolean> {
		const registrar = new ExecutorRegistrar({} as vscode.ExtensionContext, undefined, {} as KaotoCatalogService);
		return registrar['checkToolOnPath'](
			toolName,
			async () => false,
			installUrl,
			() => latest,
		);
	}

	setup(() => {
		selection = undefined;
		replaceOnPrompt = false;
		latest = true;
		warnings = [];
		openedUrls = [];

		// The activated extension shares the vscode object: a tool name that it never checks keeps its own prompts out
		stub(vscode.window, 'showWarningMessage', async (message: string) => {
			if (!message.startsWith(toolName)) {
				return undefined;
			}
			warnings.push(message);
			if (replaceOnPrompt && missingPrompt.test(message)) {
				latest = false;
			}
			return missingPrompt.test(message) ? selection : undefined;
		});
		const executeCommand = vscode.commands.executeCommand;
		stub(vscode.commands, 'executeCommand', async (command: string, ...args: unknown[]) => {
			if (command === 'vscode.open') {
				openedUrls.push(String(args[0]));
				return undefined;
			}
			return executeCommand(command, ...args);
		});
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	test('Should skip the not-installed warning when a newer initialization started while the prompt was open', async () => {
		replaceOnPrompt = true;

		const found = await checkTool();

		assert.isFalse(found);
		assert.lengthOf(warnings, 1);
		assert.match(warnings[0], missingPrompt);
	});

	test('Should show the not-installed warning while the initialization is still the latest', async () => {
		const found = await checkTool();

		assert.isFalse(found);
		assert.lengthOf(warnings, 2);
		assert.match(warnings[0], missingPrompt);
		assert.match(warnings[1], notInstalledWarning);
	});

	test('Should open the installation guide when Install is chosen after a newer initialization started', async () => {
		selection = 'Install';
		replaceOnPrompt = true;

		const found = await checkTool();

		assert.isFalse(found);
		assert.deepEqual(openedUrls, [installUrl]);
		assert.lengthOf(warnings, 1);
		assert.match(warnings[0], missingPrompt);
	});
});

suite('ExecutorRegistrar - findJavaForCamelLauncher', () => {
	const restores: (() => void)[] = [];
	let javaLookup: JavaLookup;
	let isJavaOnPath: boolean;
	let warnings: string[];

	function stub<T extends object, K extends keyof T>(target: T, key: K, value: unknown): void {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	}

	async function findJava(): Promise<string | undefined> {
		const registrar = new ExecutorRegistrar({} as vscode.ExtensionContext, undefined, {} as KaotoCatalogService);
		// The check of the PATH runs `java -version` in a shell and asks the user to install Java when it fails
		stub(registrar as unknown as { checkJavaOnPath: unknown }, 'checkJavaOnPath', async () => {
			if (!isJavaOnPath) {
				warnings.push('Java is missing on a system PATH');
			}
			return isJavaOnPath;
		});
		return registrar.findJavaForCamelLauncher(() => true);
	}

	setup(() => {
		warnings = [];
		isJavaOnPath = false;
		stub(JavaVersionChecker, 'findJava', async () => javaLookup);
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	test('Should use the Java that the Java lookup finds, also when no java is on the PATH', async () => {
		javaLookup = { status: 'found', executable: '/opt/jdk-21/bin/java', version: 21 };

		assert.equal(await findJava(), '/opt/jdk-21/bin/java');
		assert.isEmpty(warnings);
	});

	test('Should use java of the PATH when the Java lookup finds no Java 17', async () => {
		javaLookup = { status: 'tooOld', executable: 'java', version: 11 };
		isJavaOnPath = true;

		assert.equal(await findJava(), 'java');
		assert.isEmpty(warnings);
	});

	test('Should find no Java and warn when neither the lookup nor the PATH has one', async () => {
		javaLookup = { status: 'notFound' };

		assert.isUndefined(await findJava());
		assert.deepEqual(warnings, ['Java is missing on a system PATH']);
	});
});

suite('ExecutorRegistrar - scheduleUnusedLauncherCleanup', () => {
	let storage: string;
	let errorLogs: string[];
	let restoreLogError: () => void;

	setup(() => {
		storage = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-registrar-storage-'));
		errorLogs = [];
		const logError = KaotoOutputChannel.logError;
		KaotoOutputChannel.logError = (message: string) => {
			errorLogs.push(message);
		};
		restoreLogError = () => {
			KaotoOutputChannel.logError = logError;
		};
	});

	teardown(() => {
		restoreLogError();
		fs.rmSync(storage, { recursive: true, force: true });
	});

	test('Should log, not throw, when the launcher storage cannot be created, so that the extension still activates', () => {
		// a folder below a file cannot be created
		const fileInTheWay = path.join(storage, 'file-in-the-way');
		fs.writeFileSync(fileInTheWay, '');
		const subscriptions: vscode.Disposable[] = [];
		const context = { globalStorageUri: vscode.Uri.file(path.join(fileInTheWay, 'storage')), subscriptions } as unknown as vscode.ExtensionContext;
		const registrar = new ExecutorRegistrar(context, undefined, {} as KaotoCatalogService);

		assert.doesNotThrow(() => registrar.scheduleUnusedLauncherCleanup());
		assert.deepEqual(errorLogs, ['Failed to schedule the removal of the unused Camel Launchers']);
		assert.isEmpty(subscriptions);
	});

	test('Should add the scheduled cleanup to the subscriptions, so that it is cancelled on deactivation', () => {
		const subscriptions: vscode.Disposable[] = [];
		const context = { globalStorageUri: vscode.Uri.file(storage), subscriptions } as unknown as vscode.ExtensionContext;
		const registrar = new ExecutorRegistrar(context, undefined, {} as KaotoCatalogService);

		registrar.scheduleUnusedLauncherCleanup();

		assert.lengthOf(subscriptions, 1);
		subscriptions[0].dispose();
	});
});
