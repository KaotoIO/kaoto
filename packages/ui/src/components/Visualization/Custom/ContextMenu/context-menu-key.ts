/** Shift+F10 and the ContextMenu key are the keyboard equivalent of a right-click */
export const isContextMenuKey = (event: { key: string; shiftKey: boolean }): boolean =>
  (event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu';
