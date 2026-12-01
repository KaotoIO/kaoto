import { act, cleanup, renderHook } from '@testing-library/react';
import * as monaco from 'monaco-editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextFileDocument } from '../pages/Project/editors/text-file-document';
import { useSettledContent } from './useSettledContent';

const openDocument = (key: string, content: string) =>
  new TextFileDocument({ key, path: `${key}.camel.yaml`, content, save: vi.fn() });

describe('useSettledContent', () => {
  let documents: TextFileDocument[];

  beforeEach(() => {
    vi.useFakeTimers();
    documents = [openDocument('a', 'a: 1\n'), openDocument('b', 'b: 1\n')];
  });

  afterEach(() => {
    cleanup();
    documents.forEach((textDocument) => {
      textDocument.discard();
    });
    vi.useRealTimers();
    // Monaco models are global and the test files share one module graph
    expect(monaco.editor.getModels()).toEqual([]);
  });

  it('returns the content the document opened with', () => {
    const { result } = renderHook(() => useSettledContent(documents[0]));

    expect(result.current).toBe('a: 1\n');
  });

  it('follows the settled content once changes pause', () => {
    const { result } = renderHook(() => useSettledContent(documents[0]));
    documents[0].replaceContent('a: 2\n');
    expect(result.current).toBe('a: 1\n');

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(result.current).toBe('a: 2\n');
  });

  it('returns undefined without a document', () => {
    const { result } = renderHook(() => useSettledContent(undefined));

    expect(result.current).toBeUndefined();
  });

  it('follows another document', () => {
    const { result, rerender } = renderHook(({ textDocument }) => useSettledContent(textDocument), {
      initialProps: { textDocument: documents[0] },
    });

    rerender({ textDocument: documents[1] });

    expect(result.current).toBe('b: 1\n');
  });
});
