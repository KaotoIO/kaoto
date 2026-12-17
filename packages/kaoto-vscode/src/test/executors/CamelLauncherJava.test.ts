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
import { findCamelLauncherJava, findCamelLauncherJavaHome } from '../../executors/helpers/CamelLauncherJava';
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

suite('findCamelLauncherJavaHome', () => {
	let folder: string;
	let jdk: string;
	let jdkJava: string;

	const write = (file: string, text: string, mode = 0o644) => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text, { mode });
	};

	setup(function () {
		if (process.platform === 'win32') {
			this.skip(); // its links need privileges on Windows, whose tasks get no JAVA_HOME anyway
		}
		folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kaoto-launcher-java-home-')));
		jdk = path.join(folder, 'Cellar', 'openjdk', '26.0.1', 'libexec', 'openjdk.jdk', 'Contents', 'Home');
		jdkJava = path.join(jdk, 'bin', 'java');
		write(path.join(jdk, 'release'), 'JAVA_VERSION="26.0.1"\n');
		write(jdkJava, '#!/bin/sh\n', 0o755);
		write(path.join(jdk, 'bin', 'javac'), '#!/bin/sh\n', 0o755);
	});

	teardown(() => {
		if (folder) {
			fs.rmSync(folder, { recursive: true, force: true });
		}
	});

	test('gives the JDK folder of a link to its java, such as the java of Homebrew, so that the Maven wrapper of a Spring Boot or Quarkus run finds it on macOS', () => {
		const homebrewJava = path.join(folder, 'opt', 'openjdk', 'bin', 'java');
		fs.mkdirSync(path.dirname(homebrewJava), { recursive: true });
		fs.symlinkSync(jdkJava, homebrewJava);

		expect(findCamelLauncherJavaHome(homebrewJava, undefined, 'darwin')).to.equal(jdk);
	});

	test('gives the JDK folder of the Java of the PATH when the Java of JAVA_HOME was too old', () => {
		expect(findCamelLauncherJavaHome(jdkJava, '/opt/jdk 11', 'linux')).to.equal(jdk);
	});

	test('gives nothing for a java in no JDK folder, such as the shim of a version manager, whose Java can change with the folder of a task', () => {
		const shim = path.join(folder, '.asdf', 'shims', 'java');
		write(shim, `#!/bin/sh\necho "    java.home = ${jdk}" >&2\n`, 0o755);

		expect(findCamelLauncherJavaHome(shim, undefined, 'darwin')).to.be.undefined;
	});

	test('gives nothing for a java in a JRE folder, which has a release file but no javac: Maven cannot compile on it, and without JAVA_HOME the Maven wrapper takes the JDK of javac', () => {
		const jre = path.join(folder, 'jvm', 'temurin-21-jre');
		write(path.join(jre, 'release'), 'JAVA_VERSION="21.0.9"\n');
		write(path.join(jre, 'bin', 'java'), '#!/bin/sh\n', 0o755);

		expect(findCamelLauncherJavaHome(path.join(jre, 'bin', 'java'), undefined, 'linux')).to.be.undefined;
	});

	test('gives nothing for the stub of /usr/bin on macOS, whose tasks find the JDK that it runs', () => {
		write(path.join(folder, 'usr', 'bin', 'java'), '#!/bin/sh\n', 0o755);
		write(path.join(folder, 'usr', 'bin', 'javac'), '#!/bin/sh\n', 0o755); // a stub as well

		expect(findCamelLauncherJavaHome(path.join(folder, 'usr', 'bin', 'java'), undefined, 'darwin')).to.be.undefined;
	});

	test('gives nothing for a java that is gone', () => {
		expect(findCamelLauncherJavaHome(path.join(folder, 'gone', 'bin', 'java'), undefined, 'darwin')).to.be.undefined;
	});

	test('gives nothing for the Java of JAVA_HOME, which the tasks already have', () => {
		expect(findCamelLauncherJavaHome(jdkJava, jdk, 'linux')).to.be.undefined;
	});

	test('gives nothing for java, which runs the launcher when there is no Java 17 or later', () => {
		expect(findCamelLauncherJavaHome('java', undefined, 'darwin')).to.be.undefined;
	});

	test('gives nothing on Windows, whose task shells keep the PATH of VS Code', () => {
		expect(findCamelLauncherJavaHome(String.raw`C:\jdk-21\bin\java.exe`, undefined, 'win32')).to.be.undefined;
	});
});
