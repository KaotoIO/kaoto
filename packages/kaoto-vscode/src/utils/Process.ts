/**
 * Copyright 2025 Red Hat, Inc. and/or its affiliates.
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

import { window } from 'vscode';
import { exec, execFile } from 'child_process'; // NOSONAR
import { promisify } from 'util'; // NOSONAR
import { KaotoOutputChannel } from '../extension/KaotoOutputChannel';
import { JBangService } from '../services/JBangService';

export interface CommandOutput {
	stdout: string;
	stderr: string;
	success: boolean;
}

/**
 * Runs `jbang version`. When it fails, logs why: the warning that follows only says that JBang is missing, while JBang
 * can also be on the PATH and fail.
 */
export async function verifyJBangExists(): Promise<boolean> {
	const output = await runJBangCommandWithStatusBar(`version`, `Checking JBang executable on PATH...`);
	if (!output.success) {
		KaotoOutputChannel.logError(`'jbang version' failed: ${output.stderr}`);
	}
	return output.success;
}

export async function verifyJavaExists(): Promise<boolean> {
	const output = await runCommandWithStatusBar('java -version', 'Checking Java executable on PATH...');
	return output.success;
}

export async function verifyCamelPluginsAreInstalled(plugins: string[]): Promise<{ plugin: string; installed: boolean }[]> {
	return await runJBangCommandWithStatusBar(`camel@apache/camel plugin get`, `Checking Camel JBang plugins...`).then((output) => {
		return plugins.map((plugin) => ({ plugin, installed: output.stdout.includes(plugin) }));
	});
}

export async function verifyJBangTrustedSources(urls: string[]): Promise<{ url: string; exists: boolean }[]> {
	return await runJBangCommandWithStatusBar(`trust list`, `Checking JBang Trusted Sources...`).then((output) => {
		return urls.map((url) => ({ url, exists: output.stdout.includes(url) }));
	});
}

/** Runs jbang through the JBang service; the status bar message also shows while it waits for its start */
export async function runJBangCommandWithStatusBar(args: string, msg: string): Promise<CommandOutput> {
	return runWithStatusBar(() => JBangService.exec(args), msg);
}

export async function runCommandWithStatusBar(command: string, msg: string): Promise<CommandOutput> {
	return runWithStatusBar(() => promisify(exec)(command), msg);
}

/**
 * Runs a program without a shell, so that each argument reaches it as it is: a `%`, a `$` or a quote in a path is not
 * expanded.
 */
export async function runFileWithStatusBar(file: string, args: string[], msg: string): Promise<CommandOutput> {
	return runWithStatusBar(() => promisify(execFile)(file, args), msg);
}

async function runWithStatusBar(run: () => Promise<{ stdout: string; stderr: string }>, msg: string): Promise<CommandOutput> {
	const statusBarMessage = window.setStatusBarMessage(`Kaoto: ${msg}`);
	try {
		const { stdout, stderr } = await run();
		return { stdout, stderr, success: true };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { stdout: '', stderr: message, success: false };
	} finally {
		statusBarMessage.dispose();
	}
}
