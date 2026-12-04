import { describe, expect, it, vi } from 'vitest';

import {
  addEditorDevServerUser,
  getOrStartEditorDevServer,
  removeEditorDevServerUser,
  startListeningOrClose,
} from './editor-dev-server.mjs';

/** Stands in for `globalThis`, which keeps the server across a Vite restart */
const createScope = () => ({}) as Record<string, unknown>;

const createServerStub = () => ({ close: vi.fn(() => Promise.resolve()) });

describe('getOrStartEditorDevServer', () => {
  it('starts the server on the first call', async () => {
    const scope = createScope();
    const server = createServerStub();
    const startServer = vi.fn(() => Promise.resolve(server));

    await expect(getOrStartEditorDevServer(startServer, scope)).resolves.toBe(server);
    expect(startServer).toHaveBeenCalledTimes(1);
  });

  it('reuses the running server instead of starting a second one', async () => {
    // A Vite restart builds a new plugin, which must not take the port the running server still holds
    const scope = createScope();
    const server = createServerStub();
    const startServer = vi.fn(() => Promise.resolve(server));
    await getOrStartEditorDevServer(startServer, scope);

    await expect(getOrStartEditorDevServer(startServer, scope)).resolves.toBe(server);
    expect(startServer).toHaveBeenCalledTimes(1);
  });

  it('starts only one server when two callers arrive before it listens', async () => {
    const scope = createScope();
    const server = createServerStub();
    const startServer = vi.fn(() => Promise.resolve(server));

    const [first, second] = await Promise.all([
      getOrStartEditorDevServer(startServer, scope),
      getOrStartEditorDevServer(startServer, scope),
    ]);

    expect(startServer).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
  });

  it('reports a server that cannot start, for example when another process holds the port', async () => {
    const scope = createScope();
    const startServer = vi.fn(() => Promise.reject(new Error('Port 5274 is already in use')));

    await expect(getOrStartEditorDevServer(startServer, scope)).rejects.toThrow('Port 5274 is already in use');
  });

  it('tries again after a failed start, so freeing the port is enough to recover', async () => {
    const scope = createScope();
    const server = createServerStub();
    const startServer = vi
      .fn()
      .mockRejectedValueOnce(new Error('Port 5274 is already in use'))
      .mockResolvedValueOnce(server);
    await expect(getOrStartEditorDevServer(startServer, scope)).rejects.toThrow();

    await expect(getOrStartEditorDevServer(startServer, scope)).resolves.toBe(server);
    expect(startServer).toHaveBeenCalledTimes(2);
  });
});

describe('startListeningOrClose', () => {
  it('returns the server once it listens', async () => {
    const server = { ...createServerStub(), listen: vi.fn(() => Promise.resolve()) };

    await expect(startListeningOrClose(() => Promise.resolve(server))).resolves.toBe(server);
    expect(server.close).not.toHaveBeenCalled();
  });

  it('closes the server it could not start, which already watches files by then', async () => {
    const server = {
      close: vi.fn(() => Promise.resolve()),
      listen: vi.fn(() => Promise.reject(new Error('Port 5274 is already in use'))),
    };

    await expect(startListeningOrClose(() => Promise.resolve(server))).rejects.toThrow('Port 5274 is already in use');
    expect(server.close).toHaveBeenCalledTimes(1);
  });

  it('reports why the server did not start even when closing it fails too', async () => {
    const server = {
      close: vi.fn(() => Promise.reject(new Error('could not close'))),
      listen: vi.fn(() => Promise.reject(new Error('Port 5274 is already in use'))),
    };

    await expect(startListeningOrClose(() => Promise.resolve(server))).rejects.toThrow('Port 5274 is already in use');
  });
});

describe('removeEditorDevServerUser', () => {
  it('keeps the server while another Vite server still uses it', async () => {
    // On a restart Vite builds the replacement before it closes the one it replaces
    const scope = createScope();
    const server = createServerStub();
    addEditorDevServerUser(scope);
    await getOrStartEditorDevServer(() => Promise.resolve(server), scope);

    addEditorDevServerUser(scope);
    await removeEditorDevServerUser(scope);

    expect(server.close).not.toHaveBeenCalled();
  });

  it('closes the server once the last Vite server is gone', async () => {
    const scope = createScope();
    const server = createServerStub();
    addEditorDevServerUser(scope);
    await getOrStartEditorDevServer(() => Promise.resolve(server), scope);

    await removeEditorDevServerUser(scope);

    expect(server.close).toHaveBeenCalledTimes(1);
  });

  it('starts a new server after the last one was closed', async () => {
    const scope = createScope();
    const first = createServerStub();
    const second = createServerStub();
    addEditorDevServerUser(scope);
    await getOrStartEditorDevServer(() => Promise.resolve(first), scope);
    await removeEditorDevServerUser(scope);

    addEditorDevServerUser(scope);

    await expect(getOrStartEditorDevServer(() => Promise.resolve(second), scope)).resolves.toBe(second);
  });

  it('does nothing when no server was started', async () => {
    const scope = createScope();
    addEditorDevServerUser(scope);

    await expect(removeEditorDevServerUser(scope)).resolves.toBeUndefined();
  });
});
