import { fireEvent, renderHook } from '@testing-library/react';
import { FunctionComponent, MouseEvent, PropsWithChildren } from 'react';
import type { Mock } from 'vitest';

import { CanvasDefaults } from '../../Canvas/canvas.defaults';
import { MainCanvasContext } from '../../Canvas/main-canvas.context';
import { useCanvasContextMenuKey } from './canvas-context-menu-key.hook';

describe('useCanvasContextMenuKey', () => {
  let canvas: HTMLDivElement;
  let onContextMenu: Mock<(event: MouseEvent) => void>;

  const createWrapper = (mainCanvas?: { blocked: boolean }): FunctionComponent<PropsWithChildren> => {
    const Wrapper: FunctionComponent<PropsWithChildren> = ({ children }) => (
      <MainCanvasContext.Provider value={mainCanvas}>{children}</MainCanvasContext.Provider>
    );
    return Wrapper;
  };

  beforeEach(() => {
    canvas = document.createElement('div');
    canvas.id = CanvasDefaults.CANVAS_MAIN_ID;
    canvas.tabIndex = 0;
    canvas.getBoundingClientRect = () => ({ left: 10, top: 20, right: 0, bottom: 0 }) as DOMRect;
    document.body.appendChild(canvas);
    onContextMenu = vi.fn();
  });

  afterEach(() => {
    canvas.remove();
  });

  it.each([
    { name: 'Shift+F10', keyEvent: { key: 'F10', shiftKey: true } },
    { name: 'the ContextMenu key', keyEvent: { key: 'ContextMenu' } },
  ])('opens the menu at the top-left of the canvas when $name is pressed on the canvas', ({ keyEvent }) => {
    renderHook(
      () => {
        useCanvasContextMenuKey(onContextMenu);
      },
      { wrapper: createWrapper({ blocked: false }) },
    );

    const wasNotPrevented = fireEvent.keyDown(canvas, keyEvent);

    expect(wasNotPrevented).toBe(false);
    expect(onContextMenu).toHaveBeenCalledTimes(1);
    expect(onContextMenu).toHaveBeenCalledWith(
      expect.objectContaining({ clientX: 10, clientY: 20, currentTarget: canvas }),
    );
  });

  it('ignores F10 without Shift', () => {
    renderHook(
      () => {
        useCanvasContextMenuKey(onContextMenu);
      },
      { wrapper: createWrapper({ blocked: false }) },
    );

    const wasNotPrevented = fireEvent.keyDown(canvas, { key: 'F10' });

    expect(wasNotPrevented).toBe(true);
    expect(onContextMenu).not.toHaveBeenCalled();
  });

  it('ignores the key when it is pressed on an element inside the canvas', () => {
    const node = document.createElement('button');
    canvas.appendChild(node);
    renderHook(
      () => {
        useCanvasContextMenuKey(onContextMenu);
      },
      { wrapper: createWrapper({ blocked: false }) },
    );

    const wasNotPrevented = fireEvent.keyDown(node, { key: 'ContextMenu' });

    expect(wasNotPrevented).toBe(true);
    expect(onContextMenu).not.toHaveBeenCalled();
  });

  it('ignores the key while the canvas is blocked', () => {
    renderHook(
      () => {
        useCanvasContextMenuKey(onContextMenu);
      },
      { wrapper: createWrapper({ blocked: true }) },
    );

    const wasNotPrevented = fireEvent.keyDown(canvas, { key: 'ContextMenu' });

    expect(wasNotPrevented).toBe(true);
    expect(onContextMenu).not.toHaveBeenCalled();
  });

  it('ignores the key when the graph is not the one of the main canvas', () => {
    renderHook(
      () => {
        useCanvasContextMenuKey(onContextMenu);
      },
      { wrapper: createWrapper(undefined) },
    );

    const wasNotPrevented = fireEvent.keyDown(canvas, { key: 'ContextMenu' });

    expect(wasNotPrevented).toBe(true);
    expect(onContextMenu).not.toHaveBeenCalled();
  });

  it('does nothing when there is no canvas in the document', () => {
    canvas.remove();

    expect(() =>
      renderHook(
        () => {
          useCanvasContextMenuKey(onContextMenu);
        },
        { wrapper: createWrapper({ blocked: false }) },
      ),
    ).not.toThrow();
  });

  it('does not throw when there is no handler to open the menu', () => {
    renderHook(
      () => {
        useCanvasContextMenuKey(undefined);
      },
      { wrapper: createWrapper({ blocked: false }) },
    );

    expect(() => fireEvent.keyDown(canvas, { key: 'ContextMenu' })).not.toThrow();
  });

  it('stops listening when it unmounts', () => {
    const { unmount } = renderHook(
      () => {
        useCanvasContextMenuKey(onContextMenu);
      },
      {
        wrapper: createWrapper({ blocked: false }),
      },
    );
    unmount();

    const wasNotPrevented = fireEvent.keyDown(canvas, { key: 'ContextMenu' });

    expect(wasNotPrevented).toBe(true);
    expect(onContextMenu).not.toHaveBeenCalled();
  });
});
