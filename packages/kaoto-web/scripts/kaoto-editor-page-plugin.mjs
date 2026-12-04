// @ts-check
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createServer } from 'vite';

import {
  addEditorDevServerUser,
  getOrStartEditorDevServer,
  removeEditorDevServerUser,
} from './editor-dev-server.mjs';
import {
  EDITOR_ASSETS_DIR,
  EDITOR_PAGE_FILE,
  getEditorPageUnavailableHtml,
  getFilledDevEditorPage,
  getFilledEditorPage,
} from './editor-page.mjs';

const uiRoot = fileURLToPath(new URL('../../ui', import.meta.url));
/** The page template, and the bundle `yarn workspace @kaoto/kaoto build:webview` writes next to it */
const PAGE_TEMPLATE = resolve(uiRoot, 'webview.html');
const EDITOR_BUNDLE_DIR = resolve(uiRoot, 'dist-webview');
const HOST_SHIM = fileURLToPath(new URL('../assets/kaoto-host-shim.js', import.meta.url));

/**
 * The editor dev server runs next to the one of the VS Code extension, which owns 5273 (see `.vscode/tasks.json`),
 * so both can run at the same time.
 */
const DEFAULT_EDITOR_DEV_URL = 'http://127.0.0.1:5274';

/**
 * Serves and builds the Kaoto editor page, the page an embedded editor is loaded from.
 *
 * - `vite build` copies the editor bundle and the host shim into the output and writes a filled `kaoto-editor.html`.
 * - `vite` (dev) starts the editor's own dev server and serves the page it offers, filled, from this origin, so the
 *   editor hot reloads while the page stays same-origin with the app embedding it.
 *
 * @returns {import('vite').Plugin}
 */
export function kaotoEditorPagePlugin() {
  /** @type {string} */
  let base;
  /** @type {string} */
  let outDir;

  return {
    name: 'kaoto-editor-page',

    configResolved(config) {
      base = config.base;
      outDir = resolve(config.root, config.build.outDir);
    },

    async configureServer(server) {
      // `packages/ui/vite.config.mjs` reads KAOTO_DEV_URL as it loads, so it has to be set before the server starts
      const devUrl = process.env['KAOTO_DEV_URL'] ?? DEFAULT_EDITOR_DEV_URL;
      process.env['KAOTO_DEV_URL'] = devUrl;
      const devOrigin = new URL(devUrl).origin;

      // Counted before the editor server is started and dropped when this Vite server closes. A restart counts the
      // replacement before it drops the one it replaces, so the editor server survives it and is closed on shutdown.
      addEditorDevServerUser();
      server.httpServer?.once('close', () => {
        void removeEditorDevServerUser();
      });

      /**
       * Why the editor is not there, if it could not be started; the page says so instead of the dev server failing
       * @type {string | undefined}
       */
      let unavailableReason;
      try {
        await getOrStartEditorDevServer(async () => {
          const editorServer = await createServer({ root: uiRoot, mode: 'dev' });
          await editorServer.listen();
          return editorServer;
        });
        server.config.logger.info(`  ➜  Kaoto editor page: ${base}${EDITOR_PAGE_FILE} (editor from ${devOrigin})`);
      } catch (error) {
        unavailableReason = error instanceof Error ? error.message : String(error);
        server.config.logger.warn(
          `  ➜  Kaoto editor page unavailable: ${unavailableReason}. The rest of kaoto-web is unaffected.`,
        );
      }

      const pagePath = `${base}${EDITOR_PAGE_FILE}`;
      const shimPath = `${base}${EDITOR_ASSETS_DIR}/kaoto-host-shim.js`;

      // Runs before Vite strips the configured base, so the request still carries it
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0];

        if (path === shimPath) {
          void readFile(HOST_SHIM, 'utf8').then((shim) => {
            response.setHeader('Content-Type', 'text/javascript');
            response.end(shim);
          }, next);
          return;
        }

        if (path !== pagePath) {
          next();
          return;
        }

        if (unavailableReason !== undefined) {
          response.statusCode = 503;
          response.setHeader('Content-Type', 'text/html');
          response.end(getEditorPageUnavailableHtml(unavailableReason));
          return;
        }

        void (async () => {
          // The editor dev server serves the template as a regular Vite page, with the scripts Vite injects
          const editorPage = await fetch(`${devOrigin}/webview.html`);
          if (!editorPage.ok) {
            throw new Error(`Could not load the Kaoto editor page: ${editorPage.status} ${editorPage.statusText}`);
          }
          response.setHeader('Content-Type', 'text/html');
          response.end(getFilledDevEditorPage(await editorPage.text(), devOrigin, base));
        })().catch(next);
      });
    },

    /** The bundle is copied after Vite has written its own output, so `emptyOutDir` cannot remove it again */
    async writeBundle() {
      const template = await readFile(PAGE_TEMPLATE, 'utf8');
      const editorAssets = resolve(outDir, EDITOR_ASSETS_DIR);

      await cp(EDITOR_BUNDLE_DIR, editorAssets, { recursive: true });
      await cp(HOST_SHIM, resolve(editorAssets, 'kaoto-host-shim.js'));

      const page = resolve(outDir, EDITOR_PAGE_FILE);
      await mkdir(dirname(page), { recursive: true });
      await writeFile(page, getFilledEditorPage(template, base));
    },
  };
}
