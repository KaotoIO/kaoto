import { isContextMenuKey } from './context-menu-key';

describe('isContextMenuKey', () => {
  it.each([
    { name: 'Shift+F10', event: { key: 'F10', shiftKey: true }, expected: true },
    { name: 'the ContextMenu key', event: { key: 'ContextMenu', shiftKey: false }, expected: true },
    { name: 'the ContextMenu key with Shift', event: { key: 'ContextMenu', shiftKey: true }, expected: true },
    { name: 'F10 without Shift', event: { key: 'F10', shiftKey: false }, expected: false },
    { name: 'Shift+Enter', event: { key: 'Enter', shiftKey: true }, expected: false },
  ])('returns $expected for $name', ({ event, expected }) => {
    expect(isContextMenuKey(event)).toBe(expected);
  });
});
