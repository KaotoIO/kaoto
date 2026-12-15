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
import { satisfies, validate } from 'compare-versions';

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

export function isRedHatBuild(version: string): boolean {
	return version.includes('.redhat-');
}
