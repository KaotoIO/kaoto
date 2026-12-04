// @ts-check

/**
 * The editor dev server of this Node process.
 *
 * Vite rebuilds its plugins when the configuration changes, and it builds the replacement server before it closes the
 * one it replaces, so for a moment both exist. The editor dev server belongs to the process rather than to either of
 * them: it is started once, kept across restarts, and closed when the last Vite server that used it is gone.
 *
 * The handles live on `globalThis` because a restart re-evaluates this module, which resets anything held in it, while
 * the process — and the port the server listens on — stays.
 */

const SERVER_KEY = '__kaotoWebEditorDevServer';
const USERS_KEY = '__kaotoWebEditorDevServerUsers';

/** @typedef {{ close: () => Promise<unknown> }} EditorDevServer */
/** @typedef {EditorDevServer & { listen: () => Promise<unknown> }} StartableEditorDevServer */
/** @typedef {Record<string, unknown>} Scope */

/** @type {Scope} */
const defaultScope = /** @type {Scope} */ (/** @type {unknown} */ (globalThis));

/**
 * The running editor dev server, or the one being started. Starts it on the first call and reuses it afterwards, so a
 * Vite restart never takes the port the running server still holds.
 *
 * A failed start is not remembered: freeing the port is enough for the next start to succeed.
 *
 * @template {EditorDevServer} T
 * @param {() => Promise<T>} startServer
 * @param {Scope} [scope]
 * @returns {Promise<T>}
 */
export async function getOrStartEditorDevServer(startServer, scope = defaultScope) {
  const running = /** @type {Promise<T> | T | undefined} */ (scope[SERVER_KEY]);
  if (running) return await running;

  const starting = startServer();
  // Claimed before it listens, so a second caller waits for this one instead of starting its own
  scope[SERVER_KEY] = starting;
  try {
    const server = await starting;
    scope[SERVER_KEY] = server;
    return server;
  } catch (error) {
    delete scope[SERVER_KEY];
    throw error;
  }
}

/**
 * A server that listens, or nothing left behind.
 *
 * A Vite server starts watching files as it begins to listen, before it binds the port, so one that fails to listen
 * is still watching. Nothing else can close it, since it is never handed out, so it is closed here.
 *
 * @template {StartableEditorDevServer} T
 * @param {() => Promise<T>} createEditorServer
 * @returns {Promise<T>}
 */
export async function startListeningOrClose(createEditorServer) {
  const server = await createEditorServer();
  try {
    await server.listen();
    return server;
  } catch (error) {
    // Closing is best effort: the caller needs to hear why the server did not start, not why it did not close
    await server.close().catch(() => {});
    throw error;
  }
}

/**
 * Counts a Vite server that uses the editor dev server. Called as each one is configured, including the replacement
 * Vite builds on a restart.
 *
 * @param {Scope} [scope]
 */
export function addEditorDevServerUser(scope = defaultScope) {
  scope[USERS_KEY] = Number(scope[USERS_KEY] ?? 0) + 1;
}

/**
 * Drops a Vite server that used the editor dev server, and closes it once the last one is gone.
 *
 * On a restart the replacement is counted before the one it replaces is dropped, so the count never reaches zero and
 * the editor dev server keeps running. On shutdown it does, and the server is closed.
 *
 * @param {Scope} [scope]
 */
export async function removeEditorDevServerUser(scope = defaultScope) {
  const users = Number(scope[USERS_KEY] ?? 0) - 1;
  scope[USERS_KEY] = Math.max(users, 0);
  if (users > 0) return;

  const server = /** @type {EditorDevServer | Promise<EditorDevServer> | undefined} */ (scope[SERVER_KEY]);
  delete scope[SERVER_KEY];
  await (await server)?.close();
}
