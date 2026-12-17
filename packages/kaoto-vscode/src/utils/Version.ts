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
import { compare, satisfies, validate } from 'compare-versions';

export function normalizeVersionForSemver(version: string): string {
	return version.replace(/\.redhat-\d+$/, '');
}

/**
 * Whether the version satisfies the range, with a Red Hat build compared as its upstream version, or undefined for a
 * version that cannot be read.
 */
export function versionSatisfies(version: string, range: string): boolean | undefined {
	const normalized = normalizeVersionForSemver(version);
	return validate(normalized) ? satisfies(normalized, range) : undefined;
}

/**
 * Whether the text is a plain version, such as 3.40.1 or 3.40.1.redhat-00004: it starts with a digit and has only
 * letters, digits, ".", "-" and "_", so that it is safe in a file path or a shell command
 */
export function isPlainVersion(text: string): boolean {
	return /^\d[\w.-]*$/.test(text);
}

/** Whether both versions have the same major and minor version, such as 4.22.1.redhat-00008 and 4.22.2 */
export function hasSameMinorVersion(version: string, otherVersion: string): boolean {
	const getMinorVersion = (value: string) => value.split('.').slice(0, 2).join('.');
	return getMinorVersion(version) === getMinorVersion(otherVersion);
}

export function isRedHatBuild(version: string): boolean {
	return version.includes('.redhat-');
}

/**
 * Returns `version` when it is at least `minVersion` (ignoring any `.redhat-*` suffix), otherwise `minVersion`.
 * Used so Camel Launcher `test` commands never run on launchers older than 4.23: the ones before 4.22 delegate to the
 * broken JBang `CitrusJBang.java` shim instead of running Citrus natively, and the Citrus of 4.22 cannot run from the
 * launcher jar on Windows. A Red Hat launcher that meets the minimum is kept as-is.
 */
export function getLauncherVersionAtLeast(version: string, minVersion: string): string {
	const normalized = normalizeVersionForSemver(version);
	if (!validate(normalized) || !validate(minVersion)) {
		return minVersion;
	}
	return compare(normalized, minVersion, '>=') ? version : minVersion;
}

/**
 * Whether the Camel Launcher of this version is known to register its bundled `kubernetes` plugin. Measured on Windows
 * with a clean home folder: 4.22.1, 4.22.2 and 4.23.0 register it, 4.14.9 and 4.18.5 do not. The Red Hat builds do not
 * follow their upstream version (4.18.4.redhat-00008 registers it, 4.22.1.redhat-00021 does not), so none of them
 * counts as known, and neither does a version that cannot be read: an unneeded check only costs the time to start Java.
 */
export function isKubernetesPluginRegisteredByLauncher(version: string): boolean {
	return !isRedHatBuild(version) && versionSatisfies(version, '>=4.22') === true;
}
