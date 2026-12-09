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

import { KaotoOutputChannel } from '../../extension/KaotoOutputChannel';

const RUN_PROJECT_FOLDER_REGEXP = /[\\/]\.camel-jbang-run[\\/]/;
const RUN_PROJECT_ROUTES_FOLDER = '!BOOT-INF/classes/!/camel/';
const LINE_NUMBER_REGEXP = /:\d+$/;

export class Route {
	public readonly associatedFile: string;

	constructor(
		public readonly routeId: string,
		public readonly source: string,
		public readonly from?: string,
		public readonly remote?: string,
		public readonly state?: string,
		public readonly uptime?: string,
		public readonly statistics: any = {},
	) {
		this.associatedFile = this.extractFilePathFromSource(source);
	}

	private extractFilePathFromSource(source: string): string {
		const fileRegExp = /^file:(.*):\d+$/;
		const rawPath = fileRegExp.exec(source)?.[1] ?? this.getFileNameOfRunProjectSource(source);
		if (rawPath === undefined) {
			KaotoOutputChannel.logError(`Could not extract file path from source: ${source}`);
			return source;
		}

		// handle Windows paths (e.g., c:\Users...) where it may still be escaped
		if (process.platform === 'win32') {
			// ensure backslashes are preserved
			return rawPath;
		}

		// for Unix-like systems, decode URI and return
		try {
			return decodeURIComponent(rawPath);
		} catch (e) {
			KaotoOutputChannel.logError(`Failed to decode file path: ${rawPath}`);
			return rawPath;
		}
	}

	/**
	 * The name of the file that a route of a run project was copied from. Since Camel CLI 4.23,
	 * `camel run --runtime=camel-main` exports a Maven project into `.camel-jbang-run/<run>` of the folder it runs in, and
	 * runs the routes from the JAR of the application: `/work/hello.camel.yaml` then has the source
	 * `nested:/work/.camel-jbang-run/1/target/app.jar/!BOOT-INF/classes/!/camel/hello.camel.yaml:5`.
	 * The export copies each route file into `camel/` by its name, also one from another folder (such as a file in
	 * `kaoto.executor.runArguments`), so the source has the name of the file but not its folder.
	 */
	private getFileNameOfRunProjectSource(source: string): string | undefined {
		const runProjectFolderMatch = RUN_PROJECT_FOLDER_REGEXP.exec(source);
		const routesFolderIndex = source.lastIndexOf(RUN_PROJECT_ROUTES_FOLDER);
		const lineNumberMatch = LINE_NUMBER_REGEXP.exec(source);
		if (!source.startsWith('nested:') || !runProjectFolderMatch || !lineNumberMatch || routesFolderIndex < runProjectFolderMatch.index) {
			return undefined;
		}

		return source.substring(routesFolderIndex + RUN_PROJECT_ROUTES_FOLDER.length, lineNumberMatch.index);
	}
}
