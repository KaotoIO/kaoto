import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { beforeAll, describe, expect, it, vi } from 'vitest';

// Vitest runs from the package root, and `import.meta.url` is an http URL under Vite's transform
const shimSource = readFileSync(resolve(process.cwd(), 'assets/kaoto-host-shim.js'), 'utf8');

interface MessageListener {
  (event: { source?: unknown; data?: unknown }): void;
}

interface FakeWindow {
  parent: unknown;
  location: { origin: string };
  addEventListener: (type: string, listener: MessageListener) => void;
  removeEventListener: (type: string, listener: MessageListener) => void;
  __kaotoHost?: { createTransport: () => Transport };
}

interface Transport {
  send: (message: unknown) => void;
  onMessage: (handler: (message: unknown) => void) => () => void;
  dispose: () => void;
}

/** Runs the shim against a window of our own, as the editor page would */
const runShim = (window: FakeWindow): void => {
  new Function('window', shimSource)(window);
};

const createWindow = (overrides: Partial<FakeWindow> = {}): FakeWindow & { listeners: Set<MessageListener> } => {
  const listeners = new Set<MessageListener>();
  const window = {
    parent: undefined as unknown,
    location: { origin: 'https://kaoto.example' },
    addEventListener: (_type: string, listener: MessageListener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: MessageListener) => {
      listeners.delete(listener);
    },
    listeners,
    ...overrides,
  };
  return window;
};

const createFramedWindow = () => {
  const parent = { postMessage: vi.fn() };
  const window = createWindow();
  window.parent = parent;
  return { window, parent };
};

const emit = (window: { listeners: Set<MessageListener> }, event: { source?: unknown; data?: unknown }) => {
  window.listeners.forEach((listener) => {
    listener(event);
  });
};

describe('kaoto-host-shim', () => {
  beforeAll(() => {
    expect(shimSource).not.toBe('');
  });

  it('installs no host when the page is opened on its own', () => {
    // The editor then shows its "host not found" screen rather than posting messages to itself
    const window = createWindow();
    window.parent = window;

    runShim(window);

    expect(window.__kaotoHost).toBeUndefined();
  });

  it('installs a host when the page is embedded', () => {
    const { window } = createFramedWindow();

    runShim(window);

    expect(typeof window.__kaotoHost?.createTransport).toBe('function');
  });

  it('sends to the embedding page on its own origin', () => {
    const { window, parent } = createFramedWindow();
    runShim(window);

    window.__kaotoHost!.createTransport().send({ protocol: 'kaoto-host-bridge', id: 1 });

    expect(parent.postMessage).toHaveBeenCalledWith({ protocol: 'kaoto-host-bridge', id: 1 }, 'https://kaoto.example');
  });

  it('forwards the messages of the bridge', () => {
    const { window, parent } = createFramedWindow();
    runShim(window);
    const handler = vi.fn();
    window.__kaotoHost!.createTransport().onMessage(handler);

    emit(window, { source: parent, data: { protocol: 'kaoto-host-bridge', id: 2 } });

    expect(handler).toHaveBeenCalledWith({ protocol: 'kaoto-host-bridge', id: 2 });
  });

  it('ignores messages that do not belong to the bridge', () => {
    const { window, parent } = createFramedWindow();
    runShim(window);
    const handler = vi.fn();
    window.__kaotoHost!.createTransport().onMessage(handler);

    emit(window, { source: parent, data: { protocol: 'something-else' } });
    emit(window, { source: parent, data: 'a string' });
    emit(window, { source: parent, data: null });

    expect(handler).not.toHaveBeenCalled();
  });

  it('ignores messages from anyone but the embedding page', () => {
    const { window } = createFramedWindow();
    runShim(window);
    const handler = vi.fn();
    window.__kaotoHost!.createTransport().onMessage(handler);

    emit(window, { source: { postMessage: vi.fn() }, data: { protocol: 'kaoto-host-bridge', id: 3 } });

    expect(handler).not.toHaveBeenCalled();
  });

  it('stops forwarding once unsubscribed', () => {
    const { window, parent } = createFramedWindow();
    runShim(window);
    const handler = vi.fn();
    const unsubscribe = window.__kaotoHost!.createTransport().onMessage(handler);

    unsubscribe();
    emit(window, { source: parent, data: { protocol: 'kaoto-host-bridge', id: 4 } });

    expect(handler).not.toHaveBeenCalled();
  });
});
