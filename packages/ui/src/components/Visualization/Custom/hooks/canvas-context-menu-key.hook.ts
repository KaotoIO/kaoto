import { useContext, useEffect } from 'react';

import { CanvasDefaults } from '../../Canvas/canvas.defaults';
import { MainCanvasContext } from '../../Canvas/main-canvas.context';
import { isContextMenuKey } from '../ContextMenu/context-menu-key';
import { WithNodeContextMenuProps } from '../ContextMenu/withNodeContextMenu';

/**
 * Opens the canvas context menu with Shift+F10 or the ContextMenu key while the canvas itself has the focus,
 * at the top-left of the canvas. Nodes and groups open their own menus, so keys pressed on them are left to them.
 *
 * The canvas root is an ancestor of the graph's SVG, so the listener is attached to it directly.
 *
 * @param openContextMenuAt the function that opens the menu, as injected by `withNodeContextMenu`
 */
export const useCanvasContextMenuKey = (openContextMenuAt: WithNodeContextMenuProps['openContextMenuAt']) => {
  const mainCanvas = useContext(MainCanvasContext);
  const isMainCanvas = mainCanvas !== undefined;
  const isBlocked = mainCanvas?.blocked ?? false;

  useEffect(
    function openCanvasContextMenuOnKeyPress() {
      /*
       * Another surface may be mounted from the same component factory, like the off-screen one the image export
       * draws into. Its graph is not the one of `#canvas-main`, so it would open a second menu whose actions act
       * on its own throwaway controller.
       */
      if (!isMainCanvas) return;
      /*
       * The canvas root is outside the `inert` wrapper that blocks the graph, so it keeps taking the focus and its
       * keys while the canvas is blocked. The menu would let the user edit a resource that cannot be written back.
       */
      if (isBlocked) return;

      const canvas = document.getElementById(CanvasDefaults.CANVAS_MAIN_ID);
      if (!canvas) return;

      const handleKeyDown = (event: KeyboardEvent) => {
        if (!isContextMenuKey(event) || event.target !== canvas) return;

        event.preventDefault();
        // Position the context menu at the top-left of the canvas
        const rect = canvas.getBoundingClientRect();
        openContextMenuAt?.(rect.left, rect.top);
      };

      canvas.addEventListener('keydown', handleKeyDown);
      return () => {
        canvas.removeEventListener('keydown', handleKeyDown);
      };
    },
    [isBlocked, isMainCanvas, openContextMenuAt],
  );
};
