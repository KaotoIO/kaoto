// @ts-check
// The source rather than `@kaoto/kaoto/webview-html`: Vite leaves a bare specifier for Node to resolve when it loads
// this config, and Node resolves it to `packages/ui/lib`, which only exists after `build:lib`. A relative path is
// bundled with the config instead, as the plugins this config imports from `packages/ui/scripts` are.
import { escapeAttribute, fillDevWebviewHtml, fillWebviewHtml } from '../../ui/src/webview/webview-html.ts';

/** Where the editor bundle and the host shim are served, below the base URL of the app */
export const EDITOR_ASSETS_DIR = 'kaoto-editor';
/** The filled page, served at the root of the app so it never collides with the bundle's own `assets/` */
export const EDITOR_PAGE_FILE = 'kaoto-editor.html';
/** The file names `vite.config.webview.mjs` gives the editor bundle */
const EDITOR_SCRIPT_FILE = 'KaotoEditor.js';
const EDITOR_STYLESHEET_FILE = 'KaotoEditor.css';
const HOST_SHIM_FILE = 'kaoto-host-shim.js';

/**
 * The editor page is static, so it has no file to name and no resolved color scheme of its own: the loader shows the
 * light theme until the editor applies the settings the host sends it, and the file extension is the default of
 * `webview-entry.tsx`. A host that embeds the page per file replaces both.
 */
const DEFAULT_COLOR_SCHEME = 'light';
const DEFAULT_FILE_EXTENSION = 'camel.yaml';

/**
 * The URLs of the editor page, below the base URL the app is deployed under (`VITE_BASE_URL`).
 *
 * @param {string} base - base URL of the app, with a trailing slash, e.g. `/` or `/kaoto/`
 */
export function getEditorPageUrls(base) {
  const prefix = `${base}${EDITOR_ASSETS_DIR}`;

  return {
    script: `${prefix}/${EDITOR_SCRIPT_FILE}`,
    stylesheet: `${prefix}/${EDITOR_STYLESHEET_FILE}`,
    hostShim: `${prefix}/${HOST_SHIM_FILE}`,
    // The editor appends `/camel-catalog/index.json`, which `camelCatalogPlugin` serves below the base URL
    resourcesPathPrefix: base.replace(/\/$/, ''),
  };
}

/**
 * The policy of the built page.
 *
 * Unlike a VS Code webview, which gets a freshly generated page per file, this page is a static file: a nonce baked
 * into it at build time would be the same for every visitor and readable in the page source, so it would allow an
 * injected script just as readily as the real ones. The policy names the app's own origin instead, which is what
 * actually distinguishes the editor's scripts from an injected one. The page carries no inline script.
 *
 * `frame-ancestors`, which would say who may embed this page, is deliberately absent: browsers ignore it in a
 * `<meta>` policy, so only a response header can carry it. kaoto-web has no deployment of its own yet, so there is
 * no server to set it on; it belongs with the one that eventually serves the app.
 */
export function getProductionEditorPageCsp() {
  return [
    `default-src 'none'`,
    // `unsafe-eval`: `@kaoto/forms` compiles JSON schemas with Ajv, which builds validators through `new Function`
    `script-src 'self' 'unsafe-eval'`,
    // `unsafe-inline`: Carbon, PatternFly and Monaco inject their stylesheets at runtime
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob: https:`,
    `font-src 'self' data:`,
    // The editor fetches the resources the settings point at: a custom catalog, the Apicurio registry, OpenAPI documents
    `connect-src 'self' https: http: data: blob:`,
    // Monaco loads its language workers from blobs
    `worker-src 'self' blob:`,
  ].join('; ');
}

/**
 * The policy of the page the Vite dev server serves: the editor, its styles and its hot reload come from the dev
 * server, and Vite injects inline scripts into the page, which the built page does not carry.
 *
 * @param {string} devOrigin - origin of the editor dev server, e.g. `http://127.0.0.1:5274`
 */
export function getDevEditorPageCsp(devOrigin) {
  return [
    `default-src 'none'`,
    `script-src 'self' ${devOrigin} 'unsafe-inline' 'unsafe-eval'`,
    `style-src 'self' ${devOrigin} 'unsafe-inline'`,
    `img-src 'self' ${devOrigin} data: blob: https:`,
    `font-src 'self' ${devOrigin} data:`,
    `connect-src 'self' ${devOrigin} ws: wss: https: http: data: blob:`,
    `worker-src 'self' blob:`,
  ].join('; ');
}

/**
 * Fills the page template with the built bundle, for the output of `vite build`.
 *
 * @param {string} template - contents of `packages/ui/webview.html`
 * @param {string} base - base URL of the app, with a trailing slash
 */
export function getFilledEditorPage(template, base) {
  const urls = getEditorPageUrls(base);

  return fillWebviewHtml(template, {
    csp: getProductionEditorPageCsp(),
    colorScheme: DEFAULT_COLOR_SCHEME,
    fileExtension: DEFAULT_FILE_EXTENSION,
    resourcesPathPrefix: urls.resourcesPathPrefix,
    hostShim: urls.hostShim,
    // The policy names no nonce source, so the attribute the shared template carries is inert
    nonce: '',
    stylesheet: urls.stylesheet,
    script: urls.script,
  });
}

/**
 * The page shown in development when the editor dev server could not be started, for example because another process
 * holds its port. It replaces the editor rather than the app: the rest of kaoto-web keeps working.
 *
 * @param {string} reason - why the editor dev server is not there, taken from the error it failed with
 */
export function getEditorPageUnavailableHtml(reason) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Kaoto editor unavailable</title>
  </head>
  <body>
    <h1>The Kaoto editor is not available</h1>
    <p>Its development server could not be started: ${escapeAttribute(reason)}</p>
    <p>The rest of kaoto-web is unaffected. Free the port and restart kaoto-web: this page keeps reporting the
    failure of the start it was served by, so reloading it is not enough.</p>
  </body>
</html>
`;
}

/**
 * Fills the page the editor's Vite dev server serves, so the editor loads from it with hot reload while the page
 * itself is served from the app's own origin.
 *
 * @param {string} template - the page as the editor dev server serves it
 * @param {string} devOrigin - origin of the editor dev server
 * @param {string} base - base URL of the app, with a trailing slash
 */
export function getFilledDevEditorPage(template, devOrigin, base) {
  return fillDevWebviewHtml(template, devOrigin, {
    csp: getDevEditorPageCsp(devOrigin),
    colorScheme: DEFAULT_COLOR_SCHEME,
    fileExtension: DEFAULT_FILE_EXTENSION,
    hostShim: getEditorPageUrls(base).hostShim,
  });
}
