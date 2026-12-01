import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as monaco from 'monaco-editor';
import { afterEach, beforeEach, describe, expect, it, Mock, vi } from 'vitest';

import { TextFileDocument } from './text-file-document';
import { TextFileEditor } from './TextFileEditor';

const typeInEditor = (content: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Code' }), { target: { value: content } });
};

describe('TextFileEditor', () => {
  let save: Mock<(key: string, content: string) => void>;
  let textDocument: TextFileDocument;

  beforeEach(() => {
    vi.useFakeTimers();
    save = vi.fn();
    textDocument = new TextFileDocument({ key: 'schema', path: 'resources/schema.json', content: '{}', save });
  });

  afterEach(() => {
    cleanup();
    if (!textDocument.model.isDisposed()) textDocument.discard();
    vi.useRealTimers();
    // Monaco models are global and the test files share one module graph
    expect(monaco.editor.getModels()).toEqual([]);
  });

  it('shows the content of the file', () => {
    render(<TextFileEditor textDocument={textDocument} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('{}');
  });

  it('writes what is typed into the document, which saves it once typing pauses', () => {
    render(<TextFileEditor textDocument={textDocument} />);

    typeInEditor('{ "a": 1 }');

    expect(textDocument.model.getValue()).toBe('{ "a": 1 }');
    vi.advanceTimersByTime(300);
    expect(save).toHaveBeenCalledExactlyOnceWith('schema', '{ "a": 1 }');
  });

  it('leaves the document open when it closes', () => {
    const { unmount } = render(<TextFileEditor textDocument={textDocument} />);

    unmount();

    expect(textDocument.model.isDisposed()).toBe(false);
  });
});
