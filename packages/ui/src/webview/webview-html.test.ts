import { describe, expect, it } from 'vitest';

import { escapeAttribute, fillDevWebviewHtml, fillWebviewHtml } from './webview-html';

/** The parts of `webview.html` that a host fills */
const page = [
  '<html lang="en" data-theme-setting="__KAOTO_COLOR_SCHEME__">',
  '<meta http-equiv="Content-Security-Policy" content="__KAOTO_CSP__" />',
  '<link rel="stylesheet" href="/src/webview/webview-shell.scss" />',
  '<div id="kaoto-editor" data-file-extension="__KAOTO_FILE_EXTENSION__" data-resources-path-prefix="__KAOTO_RESOURCES_PATH_PREFIX__"></div>',
  '<script nonce="__KAOTO_NONCE__" src="__KAOTO_HOST_SHIM__"></script>',
  '<script type="module" nonce="__KAOTO_NONCE__" src="/src/webview/start.tsx"></script>',
].join('\n');
/** The same page as the Vite dev server serves it, with the scripts it injects */
const vitePage = [
  '<script type="module">import { injectIntoGlobalHook } from "/@react-refresh";</script>',
  '<script type="module" src="/@vite/client"></script>',
  page,
].join('\n');
const values = {
  csp: "default-src 'none'",
  colorScheme: 'dark',
  fileExtension: 'camel.yaml',
  hostShim: 'https://file+.vscode-resource/shim.js?a=1&b=2',
};

describe('webview-html', () => {
  describe('fillWebviewHtml', () => {
    const bundle = {
      ...values,
      nonce: 'abc123',
      resourcesPathPrefix: 'https://file+.vscode-resource/dist/webview/editors/kaoto',
      stylesheet: 'https://file+.vscode-resource/dist/webview/KaotoEditor.css',
      script: 'https://file+.vscode-resource/dist/webview/KaotoEditor.js',
    };

    it('loads the bundle in place of the dev stylesheet and script', () => {
      const html = fillWebviewHtml(page, bundle);

      expect(html).toContain(`<link rel="stylesheet" href="${bundle.stylesheet}" />`);
      expect(html).toContain(`<script type="module" nonce="abc123" src="${bundle.script}"></script>`);
      expect(html).toContain(
        `<script nonce="abc123" src="https://file+.vscode-resource/shim.js?a=1&amp;b=2"></script>`,
      );
      expect(html).toContain(`data-resources-path-prefix="${bundle.resourcesPathPrefix}"`);
      expect(html).toContain('<html lang="en" data-theme-setting="dark">');
      expect(html).not.toContain('/src/webview/');
      expect(html).not.toContain('__KAOTO_');
    });

    it('inserts the values as they are, without replacement patterns', () => {
      const html = fillWebviewHtml(page, { ...bundle, hostShim: 'https://file+.vscode-resource/$&/$$/shim.js' });

      expect(html).toContain('src="https://file+.vscode-resource/$&amp;/$$/shim.js"></script>');
    });

    it('refuses a page without the dev script or one of the placeholders', () => {
      expect(() => fillWebviewHtml(page.replace('/src/webview/start.tsx', '/main.js'), bundle)).toThrow(
        /missing "\/src\/webview\/start.tsx"/,
      );
      expect(() => fillWebviewHtml(page.replace('__KAOTO_CSP__', ''), bundle)).toThrow(/missing __KAOTO_CSP__/);
    });
  });

  describe('fillDevWebviewHtml', () => {
    const origin = 'http://127.0.0.1:5273';

    it('loads the editor, its loader styles and the Vite scripts from the dev server', () => {
      const html = fillDevWebviewHtml(vitePage, origin, values);

      expect(html).toContain(`<link rel="stylesheet" href="${origin}/src/webview/webview-shell.scss" />`);
      expect(html).toContain(`src="${origin}/src/webview/start.tsx"></script>`);
      expect(html).toContain(`<script type="module" src="${origin}/@vite/client"></script>`);
      expect(html).toContain(`from "${origin}/@react-refresh"`);
      expect(html).toContain(`data-resources-path-prefix="${origin}"`);
      // The dev page allows inline scripts instead of a nonce
      expect(html.split('__KAOTO_NONCE__').join('')).not.toContain('__KAOTO_');
    });

    it('fills the page values as escaped attributes', () => {
      const html = fillDevWebviewHtml(vitePage, origin, values);

      expect(html).toContain(`content="default-src 'none'"`);
      expect(html).toContain('data-file-extension="camel.yaml"');
      expect(html).toContain('src="https://file+.vscode-resource/shim.js?a=1&amp;b=2"></script>');
    });

    it('refuses a page without one of the Vite scripts', () => {
      expect(() => fillDevWebviewHtml(page, origin, values)).toThrow(/missing "\/@vite\/client"/);
    });
  });

  describe('escapeAttribute', () => {
    it('escapes the characters that end or break a double-quoted attribute', () => {
      expect(escapeAttribute('a "b" <c> & d')).toBe('a &quot;b&quot; &lt;c&gt; &amp; d');
    });
  });
});
