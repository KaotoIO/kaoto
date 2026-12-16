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
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before } from 'vscode-extension-tester';
import { integrationRunTests } from '../utils/integration-run';

describe('Community catalog', function () {
	const VSCODE_FOLDER = join(__dirname, '../../test Fixture with speci@l chars', 'kaoto-view', '.vscode');

	// The Maven build of a deployment needs the camel-maven-plugin, which Red Hat does not publish for its Camel 4 builds,
	// so the default catalog cannot be deployed. The catalog is a workspace setting. It is written before the folder is
	// opened, so that the extension prepares the Camel Launcher of this catalog when it starts.
	before(function () {
		mkdirSync(VSCODE_FOLDER, { recursive: true });
		writeFileSync(join(VSCODE_FOLDER, 'settings.json'), JSON.stringify({ 'kaoto.runtimeCatalogName': 'Camel Main 4.22.2' }));
	});

	// The other tests that open this folder use the default catalog
	after(function () {
		rmSync(VSCODE_FOLDER, { recursive: true, force: true });
	});

	integrationRunTests('Deploy');
});
