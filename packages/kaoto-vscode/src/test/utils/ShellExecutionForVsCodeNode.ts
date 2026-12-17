import * as vscode from 'vscode';

/**
 * @returns the options of a ShellExecution that runs the Node.js of VS Code (process.execPath) and ends its task with
 * the exit code of the process.
 *
 * On Windows, VS Code runs a task in PowerShell: it does not wait for Code.exe, a GUI program, and reports 0 for it,
 * and for any other program that fails it reports 1 instead of its exit code. cmd.exe waits for the program and reports
 * its exit code. Linux and macOS keep their default shell, which reports the exit code.
 */
export function getShellExecutionOptionsToRunVsCodeNode(): vscode.ShellExecutionOptions {
	const env = { ELECTRON_RUN_AS_NODE: '1' };
	return process.platform === 'win32' ? { env, executable: 'cmd.exe', shellArgs: ['/d', '/c'] } : { env };
}
