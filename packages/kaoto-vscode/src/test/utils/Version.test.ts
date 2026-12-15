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
import { assert, expect } from 'chai';
import { MIN_CAMEL_VERSION_FOR_TEST } from '../../constants';
import { getLauncherVersionAtLeast, isKubernetesPluginRegisteredByLauncher, versionSatisfies } from '../../utils/Version';

suite('Version - versionSatisfies', () => {
	test('compares a community version with the range', () => {
		expect(versionSatisfies('4.14.0', '>=4.14')).to.be.true;
		expect(versionSatisfies('4.13.0', '>=4.14')).to.be.false;
	});

	test('compares a Red Hat build as its upstream version', () => {
		expect(versionSatisfies('4.14.2.redhat-00006', '>=4.14')).to.be.true;
		expect(versionSatisfies('4.10.7.redhat-00009', '>=4.14')).to.be.false;
	});

	test('is undefined for a version that cannot be read', () => {
		expect(versionSatisfies('next', '>=4.14')).to.be.undefined;
		expect(versionSatisfies('', '>=4.14')).to.be.undefined;
		expect(versionSatisfies('4.10.7.redhat-00009-0001', '>=4.14')).to.be.undefined;
	});
});

suite('Version - getLauncherVersionAtLeast', () => {
	test('Should raise community launchers older than the minimum version', () => {
		assert.equal(getLauncherVersionAtLeast('4.22.2', MIN_CAMEL_VERSION_FOR_TEST), MIN_CAMEL_VERSION_FOR_TEST);
		assert.equal(getLauncherVersionAtLeast('4.18.4', MIN_CAMEL_VERSION_FOR_TEST), MIN_CAMEL_VERSION_FOR_TEST);
		assert.equal(getLauncherVersionAtLeast('4.14.9', MIN_CAMEL_VERSION_FOR_TEST), MIN_CAMEL_VERSION_FOR_TEST);
		assert.equal(getLauncherVersionAtLeast('4.10.7', MIN_CAMEL_VERSION_FOR_TEST), MIN_CAMEL_VERSION_FOR_TEST);
	});

	test('Should raise Red Hat launchers older than the minimum version', () => {
		assert.equal(getLauncherVersionAtLeast('4.22.1.redhat-00021', MIN_CAMEL_VERSION_FOR_TEST), MIN_CAMEL_VERSION_FOR_TEST);
		assert.equal(getLauncherVersionAtLeast('4.18.4.redhat-00008', MIN_CAMEL_VERSION_FOR_TEST), MIN_CAMEL_VERSION_FOR_TEST);
		assert.equal(getLauncherVersionAtLeast('4.14.2.redhat-00006', MIN_CAMEL_VERSION_FOR_TEST), MIN_CAMEL_VERSION_FOR_TEST);
	});

	test('Should keep Red Hat launchers that already meet the minimum version', () => {
		assert.equal(getLauncherVersionAtLeast('4.23.0.redhat-00001', MIN_CAMEL_VERSION_FOR_TEST), '4.23.0.redhat-00001');
	});

	test('Should keep community launchers from the minimum version on', () => {
		assert.equal(getLauncherVersionAtLeast('4.23.0', MIN_CAMEL_VERSION_FOR_TEST), '4.23.0');
		assert.equal(getLauncherVersionAtLeast('4.24.0', MIN_CAMEL_VERSION_FOR_TEST), '4.24.0');
	});

	test('Should fall back to the minimum version when the version cannot be read', () => {
		assert.equal(getLauncherVersionAtLeast('latest', MIN_CAMEL_VERSION_FOR_TEST), MIN_CAMEL_VERSION_FOR_TEST);
	});
});

suite('Version - isKubernetesPluginRegisteredByLauncher', () => {
	test('Should be true for community launchers from 4.22 on', () => {
		for (const version of ['4.22.0', '4.22.1', '4.22.2', '4.23.0', '5.0.0']) {
			assert.isTrue(isKubernetesPluginRegisteredByLauncher(version), version);
		}
	});

	test('Should be false for community launchers before 4.22', () => {
		for (const version of ['4.14.9', '4.18.5', '4.21.0']) {
			assert.isFalse(isKubernetesPluginRegisteredByLauncher(version), version);
		}
	});

	test('Should be false for Red Hat builds, also when their upstream version registers the plugin', () => {
		for (const version of ['4.18.4.redhat-00008', '4.22.1.redhat-00021']) {
			assert.isFalse(isKubernetesPluginRegisteredByLauncher(version), version);
		}
	});

	test('Should be false for a version that cannot be read', () => {
		assert.isFalse(isKubernetesPluginRegisteredByLauncher('latest'));
	});
});
