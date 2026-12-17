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
import { exec, execFile } from 'child_process'; // NOSONAR

/** The least time between two jbang starts on Windows */
const START_GAP_MS = 1500;

const JBANG_EXECUTABLE = 'jbang';

export interface JBangOutput {
	stdout: string;
	stderr: string;
}

/**
 * Starts every jbang that the extension runs itself, on all platforms.
 *
 * On Windows, jbang.cmd writes the output of jbang to `%RANDOM%.jbang.tmp` in its cache folder, and cmd.exe seeds
 * `%RANDOM%` with the current second: two jbang that start in the same second share the file, and one of them fails
 * with "The process cannot access the file because it is being used by another process". The service starts them at
 * least 1.5 s apart there. It never waits for a jbang to end, so a slow one holds up no other.
 */
export class JBangService {
	/** Resolves when the next jbang may start */
	private static nextTurn: Promise<void> = Promise.resolve();

	/**
	 * Runs `jbang <args>` in a shell, which jbang.cmd needs on Windows.
	 * @param args the arguments, quoted for the shell
	 * @returns the output; rejects with the error of a failed jbang, with its stdout and stderr
	 */
	static async exec(args: string, options: { cwd?: string } = {}): Promise<JBangOutput> {
		await this.waitForTurn();
		return new Promise((resolve, reject) => {
			exec(`${JBANG_EXECUTABLE} ${args}`, { cwd: options.cwd }, (error, stdout, stderr) =>
				settle(resolve, reject, error, String(stdout), String(stderr)),
			);
		});
	}

	/**
	 * Runs jbang without a shell, so that each argument reaches it as it is.
	 * @returns the output; rejects with the error of a failed jbang, with its stdout and stderr
	 */
	static async execFile(args: string[], options: { cwd?: string } = {}): Promise<JBangOutput> {
		await this.waitForTurn();
		return new Promise((resolve, reject) => {
			// jbang is found on the PATH by design: Kaoto asks users to install it there and checks it at startup
			execFile(JBANG_EXECUTABLE, args, { cwd: options.cwd }, (error, stdout, stderr) => settle(resolve, reject, error, String(stdout), String(stderr))); // NOSONAR
		});
	}

	/** Resolves at once outside Windows; there, 1.5 s after the turn of the jbang before, or at once when that has passed */
	private static waitForTurn(): Promise<void> {
		if (process.platform !== 'win32') {
			return Promise.resolve();
		}
		const turn = this.nextTurn;
		this.nextTurn = turn.then(() => this.sleep(START_GAP_MS));
		return turn;
	}

	private static sleep(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

function settle(resolve: (output: JBangOutput) => void, reject: (error: Error) => void, error: Error | null, stdout: string, stderr: string): void {
	if (error) {
		reject(Object.assign(error, { stdout, stderr }));
	} else {
		resolve({ stdout, stderr });
	}
}
