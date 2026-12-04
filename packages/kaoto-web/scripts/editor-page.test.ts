import { describe, expect, it } from 'vitest';

import {
  EDITOR_ASSETS_DIR,
  EDITOR_PAGE_FILE,
  getDevEditorPageCsp,
  getEditorPageUnavailableHtml,
  getEditorPageUrls,
  getFilledEditorPage,
  getProductionEditorPageCsp,
} from './editor-page.mjs';

/** The parts of `packages/ui/webview.html` that a host fills */
const template = [
  '<html lang="en" data-theme-setting="__KAOTO_COLOR_SCHEME__">',
  '<meta http-equiv="Content-Security-Policy" content="__KAOTO_CSP__" />',
  '<link rel="stylesheet" href="/src/webview/webview-shell.scss" />',
  '<div id="kaoto-editor" data-file-extension="__KAOTO_FILE_EXTENSION__" data-resources-path-prefix="__KAOTO_RESOURCES_PATH_PREFIX__"></div>',
  '<script nonce="__KAOTO_NONCE__" src="__KAOTO_HOST_SHIM__"></script>',
  '<script type="module" nonce="__KAOTO_NONCE__" src="/src/webview/start.tsx"></script>',
].join('\n');

describe('getEditorPageUrls', () => {
  it('puts the bundle below the base URL and the catalog next to it', () => {
    const urls = getEditorPageUrls('/');

    expect(urls.script).toBe(`/${EDITOR_ASSETS_DIR}/KaotoEditor.js`);
    expect(urls.stylesheet).toBe(`/${EDITOR_ASSETS_DIR}/KaotoEditor.css`);
    expect(urls.hostShim).toBe(`/${EDITOR_ASSETS_DIR}/kaoto-host-shim.js`);
  });

  it('respects a base URL the app is deployed below', () => {
    const urls = getEditorPageUrls('/kaoto/');

    expect(urls.script).toBe(`/kaoto/${EDITOR_ASSETS_DIR}/KaotoEditor.js`);
    expect(urls.hostShim).toBe(`/kaoto/${EDITOR_ASSETS_DIR}/kaoto-host-shim.js`);
  });

  it('points the resources prefix at the base, so the editor finds /camel-catalog next to the page', () => {
    // The editor appends `/camel-catalog/index.json`, so the prefix carries no trailing slash
    expect(getEditorPageUrls('/').resourcesPathPrefix).toBe('');
    expect(getEditorPageUrls('/kaoto/').resourcesPathPrefix).toBe('/kaoto');
  });
});

describe('getProductionEditorPageCsp', () => {
  it('allows scripts from the page origin only, with no nonce source', () => {
    const csp = getProductionEditorPageCsp();

    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self' 'unsafe-eval'");
    // A static page cannot mint a nonce per response, so the policy must not pretend to rely on one
    expect(csp).not.toContain('nonce-');
  });

  it('allows what the editor needs: inline styles, blob workers and remote resources', () => {
    const csp = getProductionEditorPageCsp();

    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain('connect-src');
  });
});

describe('getDevEditorPageCsp', () => {
  it('also allows the dev server origin and the inline scripts Vite injects', () => {
    const csp = getDevEditorPageCsp('http://127.0.0.1:5274');

    expect(csp).toContain('http://127.0.0.1:5274');
    expect(csp).toContain("'unsafe-inline'");
    // Vite's hot reload socket
    expect(csp).toContain('ws:');
  });
});

describe('getFilledEditorPage', () => {
  it('leaves no placeholder in the page', () => {
    const page = getFilledEditorPage(template, '/');

    expect(page).not.toContain('__KAOTO_');
  });

  it('leaves no dev path in the page', () => {
    const page = getFilledEditorPage(template, '/');

    expect(page).not.toContain('/src/webview/');
  });

  it('links the built bundle below the base URL', () => {
    const page = getFilledEditorPage(template, '/kaoto/');

    expect(page).toContain(`src="/kaoto/${EDITOR_ASSETS_DIR}/KaotoEditor.js"`);
    expect(page).toContain(`href="/kaoto/${EDITOR_ASSETS_DIR}/KaotoEditor.css"`);
    expect(page).toContain(`src="/kaoto/${EDITOR_ASSETS_DIR}/kaoto-host-shim.js"`);
  });

  it('says why the page is unavailable when the editor dev server could not start', () => {
    const html = getEditorPageUnavailableHtml('Port 5274 is already in use');

    expect(html).toContain('Port 5274 is already in use');
  });

  it('asks for a restart, since the page reports the start it was served by', () => {
    const html = getEditorPageUnavailableHtml('Port 5274 is already in use');

    expect(html).toContain('restart kaoto-web');
  });

  it('escapes the reason, which comes from an error message', () => {
    const html = getEditorPageUnavailableHtml('<script>alert(1)</script>');

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('is written next to the bundle directory, not inside it', () => {
    // The bundle resolves its own assets against the script URL, so the page may sit at the root
    expect(EDITOR_PAGE_FILE).toBe('kaoto-editor.html');
    expect(EDITOR_PAGE_FILE.includes('/')).toBe(false);
  });
});
