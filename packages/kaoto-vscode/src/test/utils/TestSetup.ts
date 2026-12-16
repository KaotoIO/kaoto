import * as vscode from 'vscode';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';

/**
 * Get or create extension context for tests
 */
export async function getExtensionContext(): Promise<vscode.ExtensionContext> {
	const extension = vscode.extensions.getExtension('redhat.vscode-kaoto');
	if (!extension) {
		throw new Error('Extension not found');
	}
	await extension.activate();

	// Get context from extension exports or create a minimal mock context
	let context = extension.exports?.context;
	if (!context?.extensionPath) {
		// Create a minimal mock context for tests
		const extensionPath = extension.extensionPath;
		context = {
			extensionPath: extensionPath,
			globalState: {
				get: () => undefined,
				update: async () => {},
				keys: () => [],
				setKeysForSync: () => {},
			},
			workspaceState: {
				get: () => undefined,
				update: async () => {},
				keys: () => [],
				setKeysForSync: () => {},
			},
		} as any;
	}

	return context;
}

/**
 * Root of the extension under test, where its packaged assets live.
 * Do not use process.cwd(): on Windows the extension host runs from the VS Code install folder.
 */
export function getExtensionUri(): vscode.Uri {
	const extension = vscode.extensions.getExtension('redhat.vscode-kaoto');
	if (!extension) {
		throw new Error('Extension not found');
	}
	return extension.extensionUri;
}

/**
 * The settings that the extension contributes in its package.json, by setting name, with the schema of each one.
 */
export function getContributedSettings(): Record<string, unknown> {
	const extension = vscode.extensions.getExtension('redhat.vscode-kaoto');
	if (!extension) {
		throw new Error('Extension not found');
	}
	const sections: { properties?: Record<string, unknown> }[] = [extension.packageJSON.contributes.configuration].flat();
	return Object.assign({}, ...sections.map((section) => section.properties ?? {}));
}

/**
 * Absolute path of the workspace folder opened for the tests.
 * It is a per-run copy of the fixture folder, see .vscode-test.mjs
 */
export function getTestWorkspaceFolder(): string {
	const folder = vscode.workspace.workspaceFolders?.[0];
	if (!folder) {
		throw new Error('No workspace folder available for testing');
	}
	return folder.uri.fsPath;
}

/**
 * Close every editor left open by earlier tests, in every editor group.
 * The extension test host closes dirty editors without a save prompt and discards their changes.
 */
export async function closeAllEditors(): Promise<void> {
	await vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap((group) => group.tabs));
	const left = vscode.window.tabGroups.all.reduce((count, group) => count + group.tabs.length, 0);
	if (left > 0) {
		throw new Error(`Could not close the remaining ${left} editor tab(s)`);
	}
}

/**
 * Snapshot the KaotoCatalogService singleton; every `new KaotoCatalogService()` replaces it.
 * Call the returned function to put the previous instance back.
 */
export function preserveKaotoCatalogServiceInstance(): () => void {
	const holder = KaotoCatalogService as unknown as { instance: KaotoCatalogService | undefined };
	const previous = holder.instance;
	return () => {
		holder.instance = previous;
	};
}

/**
 * Initialize KaotoCatalogService for tests
 * This should be called in test setup/suiteSetup
 */
export async function initializeKaotoCatalogService(): Promise<KaotoCatalogService> {
	const context = await getExtensionContext();
	const catalogService = new KaotoCatalogService(context);
	await catalogService.initialize();

	return catalogService;
}
