// @ts-check

/**
 * Custom Vite plugin that answers every WebSocket upgrade on the preview server with a 404.
 *
 * Cypress serves its runner from the application's own origin and the runner then opens a WebSocket
 * back to it, for instance `/__socket-graphql`. Cypress forwards that upgrade to the preview server
 * instead of answering it itself. `vite preview` registers no `upgrade` listener, so Node treats the
 * request as an ordinary one, the SPA fallback replies `200 OK` with `index.html`, and Cypress —
 * which expects either a 101 or a refusal — dies on `read ECONNRESET` before the first spec runs.
 * This is what takes the WebKit lane down; the Chromium lanes never open that socket.
 *
 * Registering this listener changes how the preview server answers every upgrade, not only
 * Cypress's: Node routes an upgrade to the middleware stack only while no listener exists. That is
 * harmless here, because the preview server serves a static build and speaks no WebSocket protocol,
 * so an HTML page was never a usable answer to any of them.
 *
 * Preview only. The hook is not called for the dev server, and the build is untouched.
 *
 * @returns {import('vite').Plugin}
 */
export function previewWebSocket404Plugin() {
  return {
    name: 'kaoto-preview-websocket-404',

    configurePreviewServer(server) {
      server.httpServer.on('upgrade', (_request, socket) => {
        socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      });
    },
  };
}
