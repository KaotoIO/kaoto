export const DEFAULT_CAMEL_VERSION_FALLBACK: string = '4.22.1';

/**
 * Minimum version of the Camel CLI, of JBang or the Camel Launcher, for the 'camel test' commands. Before 4.22 the test
 * plugin uses a broken JBang shim, and the Citrus 5.0.0 of 4.22 fails on Windows on the `nested:` URLs of the launcher
 * jar (CAMEL-28345).
 */
export const MIN_CAMEL_VERSION_FOR_TEST: string = '4.23.0';

/**
 * Minimum version of the Camel Launcher for the 'camel infra' commands. From 4.14.1 to 4.16.0, `infra list --json` fails
 * with a NullPointerException (fixed by CAMEL-22732 in 4.17.0), so Kaoto cannot list the services.
 */
export const MIN_CAMEL_VERSION_FOR_INFRA: string = '4.17.0';

export const KAOTO_EDITOR_VIEW_TYPE = 'webviewEditorsKaoto';

/**
 * Where the built extension keeps the `@kaoto/camel-catalog` that webpack copies into it, relative to the extension root.
 * It must match the copy target in `webpack.config.js`.
 */
export const BUNDLED_CATALOG_PATH = 'dist/webview/editors/kaoto/camel-catalog';
