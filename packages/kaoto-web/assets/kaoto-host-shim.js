/*
 * Kaoto host shim for kaoto-web.
 *
 * Defines window.__kaotoHost for the Kaoto editor page. The editor bundle only knows the KaotoHost contract
 * (createTransport(): MessageTransport); everything specific to an embedded page lives here. Load this file with a
 * classic <script> before the editor module script.
 */
(function () {
  'use strict';

  const parentWindow = window.parent;

  // The page was opened on its own rather than embedded. Leaving window.__kaotoHost undefined makes the editor show
  // its "host not found" screen, instead of posting messages to itself and waiting for an answer that never comes.
  if (!parentWindow || parentWindow === window) {
    return;
  }

  window.__kaotoHost = {
    createTransport() {
      return {
        send(message) {
          // The editor page is served by kaoto-web, so the embedding page shares its origin
          parentWindow.postMessage(message, window.location.origin);
        },
        onMessage(handler) {
          const listener = (event) => {
            if (event.source !== parentWindow) {
              return;
            }
            const data = event.data;
            if (data && typeof data === 'object' && data.protocol === 'kaoto-host-bridge') {
              handler(data);
            }
          };
          window.addEventListener('message', listener);
          return () => {
            window.removeEventListener('message', listener);
          };
        },
        dispose() {},
      };
    },
  };
})();
