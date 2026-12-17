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
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { findCamelLauncherJava } from '../../executors/helpers/CamelLauncherJava';
import { JavaLookup, JavaVersionChecker } from '../../utils/JavaVersionChecker';

suite('findCamelLauncherJava', () => {
	const originalFindJava = JavaVersionChecker.findJava;
	let pathFolder: string;
	let pathJava: string;
	let requiredVersions: number[];

	const lookUp = (lookup: JavaLookup) => {
		JavaVersionChecker.findJava = async (requiredVersion: number) => {
			requiredVersions.push(requiredVersion);
			return lookup;
		};
	};

	setup(function () {
		if (process.platform === 'win32') {
			this.skip(); // the PATH lookup goes by the execute permission, which Windows does not have
		}
		pathFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-launcher-java-'));
		pathJava = path.join(pathFolder, 'java');
		fs.writeFileSync(pathJava, '#!/bin/sh\n', { mode: 0o755 });
		requiredVersions = [];
	});

	teardown(() => {
		JavaVersionChecker.findJava = originalFindJava;
		if (pathFolder) {
			fs.rmSync(pathFolder, { recursive: true, force: true });
		}
	});

	test('gives the java of the PATH by its path, so that the shell of a task cannot run another java', async () => {
		lookUp({ status: 'found', executable: 'java', version: 21 });

		expect(await findCamelLauncherJava(pathFolder, 'darwin')).to.equal(pathJava);
		expect(requiredVersions).to.deep.equal([17]);
	});

	test('gives the Java of JAVA_HOME as it is', async () => {
		lookUp({ status: 'found', executable: '/opt/jdk 21/bin/java', version: 21 });

		expect(await findCamelLauncherJava(pathFolder, 'linux')).to.equal('/opt/jdk 21/bin/java');
	});

	test('gives java when the PATH no longer has it', async () => {
		lookUp({ status: 'found', executable: 'java', version: 21 });

		expect(await findCamelLauncherJava(path.join(pathFolder, 'missing'), 'darwin')).to.equal('java');
	});

	test('gives java on Windows, whose task shells keep the PATH of VS Code', async () => {
		lookUp({ status: 'found', executable: 'java', version: 21 });

		expect(await findCamelLauncherJava(pathFolder, 'win32')).to.equal('java');
	});
});
