import * as monaco from 'monaco-editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextFileDocument, textFileUri } from './text-file-document';

const createDocument = (save = vi.fn()) =>
  new TextFileDocument({ key: 'k1', path: 'resources/schema.json', content: '{}', save });

/** Replaces the whole content, as typing in the editor would */
const typeText = (textDocument: TextFileDocument, text: string) => {
  textDocument.model.applyEdits([{ range: textDocument.model.getFullModelRange(), text }]);
};

describe('TextFileDocument', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    // Monaco models are global and the test files share one module graph
    expect(monaco.editor.getModels()).toEqual([]);
  });

  it('holds the content in a model named after the key, in the language of the path', () => {
    const textDocument = createDocument();

    expect(textDocument.model.getValue()).toBe('{}');
    expect(textDocument.model.uri.toString()).toBe(textFileUri('k1').toString());
    expect(textDocument.model.getLanguageId()).toBe('json');

    textDocument.close();
  });

  it('saves the content once changes pause for 300 ms', () => {
    const save = vi.fn();
    const textDocument = createDocument(save);

    typeText(textDocument, '{ "a"');
    typeText(textDocument, '{ "a": 1 }');
    vi.advanceTimersByTime(299);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(save).toHaveBeenCalledExactlyOnceWith('k1', '{ "a": 1 }');
    textDocument.close();
  });

  it('saves a pending change right away when it closes, and disposes the model', () => {
    const save = vi.fn();
    const textDocument = createDocument(save);
    typeText(textDocument, '{ "a": 1 }');

    textDocument.close();

    expect(save).toHaveBeenCalledExactlyOnceWith('k1', '{ "a": 1 }');
    expect(textDocument.model.isDisposed()).toBe(true);
  });

  it('saves nothing when it closes without a change', () => {
    const save = vi.fn();
    const textDocument = createDocument(save);

    textDocument.close();

    expect(save).not.toHaveBeenCalled();
  });

  it('discards a pending change and disposes the model', () => {
    const save = vi.fn();
    const textDocument = createDocument(save);
    typeText(textDocument, '{ "a": 1 }');

    textDocument.discard();
    vi.advanceTimersByTime(300);

    expect(save).not.toHaveBeenCalled();
    expect(textDocument.model.isDisposed()).toBe(true);
  });

  it('saves a pending change when the page is left', () => {
    const save = vi.fn();
    const textDocument = createDocument(save);
    typeText(textDocument, '{ "a": 1 }');

    globalThis.dispatchEvent(new Event('pagehide'));

    expect(save).toHaveBeenCalledExactlyOnceWith('k1', '{ "a": 1 }');
    textDocument.close();
    expect(save).toHaveBeenCalledOnce();
  });

  it('stops listening to the page once closed', () => {
    const save = vi.fn();
    const textDocument = createDocument(save);
    typeText(textDocument, '{ "a": 1 }');
    textDocument.close();

    globalThis.dispatchEvent(new Event('pagehide'));

    expect(save).toHaveBeenCalledOnce();
  });

  it.each([
    ['resources/notes.txt', 'plaintext'],
    ['resources/schema.xsd', 'xml'],
  ])('follows a move to %s with the language %s and keeps the model', (path, language) => {
    const textDocument = createDocument();
    const model = textDocument.model;

    textDocument.followMove(path);

    expect(textDocument.model).toBe(model);
    expect(model.getLanguageId()).toBe(language);
    textDocument.close();
  });
});
