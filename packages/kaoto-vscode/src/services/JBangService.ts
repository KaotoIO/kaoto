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
	 * Runs jbang so that each argument reaches it as it is. Outside Windows it runs without a shell. On Windows it runs
	 * through cmd.exe, with each argument in double quotes: without a shell Node finds only a jbang.exe there, and jbang
	 * can be only jbang.cmd.
	 * @returns the output; rejects with the error of a failed jbang, with its stdout and stderr, and on Windows, without
	 * taking a turn, for an argument that cmd.exe would change, see {@link getCmdCommandLine}
	 */
	static async execFile(args: string[], options: { cwd?: string } = {}): Promise<JBangOutput> {
		const commandLine = process.platform === 'win32' ? getCmdCommandLine(JBANG_EXECUTABLE, args) : undefined;
		await this.waitForTurn();
		return new Promise((resolve, reject) => {
			const callback = (error: Error | null, stdout: string | Buffer, stderr: string | Buffer) =>
				settle(resolve, reject, error, String(stdout), String(stderr));
			// jbang is found on the PATH by design: Kaoto asks users to install it there and checks it at startup
			if (commandLine === undefined) {
				execFile(JBANG_EXECUTABLE, args, { cwd: options.cwd }, callback); // NOSONAR
			} else {
				exec(commandLine, { cwd: options.cwd }, callback); // NOSONAR
			}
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

/** What cmd.exe still changes inside double quotes: it expands `%` and, with delayed expansion as in jbang.cmd, `!`; a CALL as in jbang.cmd doubles `^`; `"` ends the quotes; a line break ends the command */
const CHARACTERS_THAT_CMD_CHANGES_INSIDE_QUOTES = /["%!^\r\n]/;

/**
 * Builds the line that cmd.exe runs: the program by its bare name, which cmd.exe looks for on the PATH with each
 * extension of PATHEXT, so it finds jbang.cmd, and each argument in double quotes, which keep `&`, `|`, `<`, `>`, `(`,
 * `)` and spaces from cmd.exe. The name stays bare: a batch file found on the PATH under a quoted name gets the
 * current folder as `%~dp0`, and jbang.cmd finds its jar with `%~dp0`.
 * @throws for an argument with a character that cmd.exe would still change, see {@link CHARACTERS_THAT_CMD_CHANGES_INSIDE_QUOTES}
 */
function getCmdCommandLine(command: string, args: string[]): string {
	return [command, ...args.map(getCmdQuotedArgument)].join(' ');
}

function getCmdQuotedArgument(argument: string): string {
	if (CHARACTERS_THAT_CMD_CHANGES_INSIDE_QUOTES.test(argument)) {
		throw new Error(`Cannot pass the argument ${argument} to jbang through cmd.exe, which changes ", %, !, ^ and line breaks even inside double quotes`);
	}
	// A program reads the backslashes before a quote as escaping it: double those at the end, before the closing quote
	let endOfText = argument.length;
	while (endOfText > 0 && argument[endOfText - 1] === '\\') {
		endOfText--;
	}
	return `"${argument}${argument.slice(endOfText)}"`;
}

function settle(resolve: (output: JBangOutput) => void, reject: (error: Error) => void, error: Error | null, stdout: string, stderr: string): void {
	if (error) {
		reject(Object.assign(error, { stdout, stderr }));
	} else {
		resolve({ stdout, stderr });
	}
}
