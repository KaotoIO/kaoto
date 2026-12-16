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
import { expect } from 'chai';
import * as vscode from 'vscode';
import { CamelCommandAPI } from '../../executors/api/CamelCommandAPI';
import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { StepsOnSaveManager } from '../../services/StepsOnSaveManager';
import { CamelTaskFactory } from '../../tasks/CamelTaskFactory';

suite('StepsOnSaveManager - updateDependencies', () => {
	const restores: (() => void)[] = [];
	const docPath = '/tmp/route.camel.yaml';
	const pomPath = '/tmp/pom.xml';
	let configuredVersion: string | undefined;
	let dependencyUpdateCalls: Array<{ pomPath: string; docPath: string; cwd?: string }>;
	let warnings: string[];

	const stub = <T extends object, K extends keyof T>(target: T, key: K, value: unknown): void => {
		const original = target[key];
		Object.defineProperty(target, key, { value, configurable: true, writable: true });
		restores.push(() => Object.defineProperty(target, key, { value: original, configurable: true, writable: true }));
	};

	setup(() => {
		configuredVersion = undefined;
		dependencyUpdateCalls = [];
		warnings = [];

		stub(KaotoCatalogService, 'getInstance', () => ({
			getSelectedIntegrationCatalog: async () => undefined,
			getCamelVersionForCLI: () => configuredVersion,
		}));
		stub(CamelCommandAPI, 'dependencyUpdate', async (pom: string, doc: string, cwd?: string) => {
			dependencyUpdateCalls.push({ pomPath: pom, docPath: doc, cwd });
			return { execution: new vscode.ShellExecution('camel') };
		});
		stub(CamelTaskFactory, 'createSilent', () => ({
			executeAndWaitWithProgress: async () => {},
		}));
		stub(KaotoOutputChannel, 'logWarning', (message: string) => {
			warnings.push(message);
		});
		stub(KaotoOutputChannel, 'logInfo', () => {});
		stub(KaotoOutputChannel, 'logError', () => {});
		stub(vscode.window, 'setStatusBarMessage', () => ({ dispose: () => {} }));
	});

	teardown(() => {
		while (restores.length > 0) {
			restores.pop()!();
		}
	});

	for (const version of ['4.10.7', '4.10.7.redhat-00009']) {
		test(`skips the dependency update when the Camel version is older than 4.14 (${version})`, async () => {
			configuredVersion = version;

			await StepsOnSaveManager.instance.updateDependencies(docPath, pomPath);

			expect(dependencyUpdateCalls).to.be.empty;
			expect(warnings).to.deep.equal(['Camel version is <4.14. Skipping update on save for Camel dependencies in pom.xml.']);
		});
	}

	for (const version of ['4.14.0', '4.14.2.redhat-00006']) {
		test(`runs the dependency update when the Camel version is at least 4.14 (${version})`, async () => {
			configuredVersion = version;

			await StepsOnSaveManager.instance.updateDependencies(docPath, pomPath);

			expect(dependencyUpdateCalls).to.deep.equal([{ pomPath, docPath, cwd: '/tmp' }]);
			expect(warnings).to.be.empty;
		});
	}

	for (const unreadableVersion of ['next', '4.10.7.redhat-00009-0001']) {
		test(`runs the dependency update when the Camel version cannot be read (${unreadableVersion})`, async () => {
			configuredVersion = unreadableVersion;

			await StepsOnSaveManager.instance.updateDependencies(docPath, pomPath);

			expect(dependencyUpdateCalls).to.deep.equal([{ pomPath, docPath, cwd: '/tmp' }]);
			expect(warnings).to.be.empty;
		});
	}
});
