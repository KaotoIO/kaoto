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

  describe('replacing the content', () => {
    const createRoute = (save = vi.fn()) =>
      new TextFileDocument({ key: 'k1', path: 'route.camel.yaml', content: 'a: 1\nb: 2\n', save });

    it('replaces only the changed part as one undo step', () => {
      const textDocument = createRoute();
      const changes: monaco.editor.IModelContentChange[] = [];
      textDocument.model.onDidChangeContent((event) => changes.push(...event.changes));

      textDocument.replaceContent('a: 1\nb: 3\n');

      expect(textDocument.model.getValue()).toBe('a: 1\nb: 3\n');
      expect(changes).toHaveLength(1);
      expect(changes[0].range.startLineNumber).toBe(2);
      expect(changes[0].range.startColumn).toBe(4);
      void textDocument.model.undo();
      expect(textDocument.model.getValue()).toBe('a: 1\nb: 2\n');
      textDocument.close();
    });

    it.each([
      ['log: "😀"\n', 'log: "😃"\n'],
      ['log: "😀"\n', 'log: "😃😀"\n'],
      ['log: "😃😀"\n', 'log: "😀"\n'],
    ])('keeps characters made of two code units whole, from %j to %j', (content, newContent) => {
      const textDocument = new TextFileDocument({ key: 'k1', path: 'route.camel.yaml', content, save: vi.fn() });

      textDocument.replaceContent(newContent);

      expect(textDocument.model.getValue()).toBe(newContent);
      textDocument.close();
    });

    describe('in a model with Windows line breaks', () => {
      const createWindowsRoute = (save = vi.fn()) =>
        new TextFileDocument({ key: 'k1', path: 'route.camel.yaml', content: 'a: 1\r\nb: 2\r\n', save });

      it('replaces only the changed part of what the canvas reports with Unix line breaks', () => {
        const textDocument = createWindowsRoute();
        const changes: monaco.editor.IModelContentChange[] = [];
        textDocument.model.onDidChangeContent((event) => changes.push(...event.changes));

        textDocument.replaceContent('a: 1\nb: 3\n');

        expect(textDocument.model.getValue()).toBe('a: 1\r\nb: 3\r\n');
        expect(changes).toHaveLength(1);
        expect(changes[0].range.startLineNumber).toBe(2);
        textDocument.close();
      });

      it('does nothing when the content differs only in its line breaks', () => {
        const save = vi.fn();
        const textDocument = createWindowsRoute(save);

        textDocument.replaceContent('a: 1\nb: 2\n');
        vi.advanceTimersByTime(300);

        expect(textDocument.model.canUndo()).toBe(false);
        expect(save).not.toHaveBeenCalled();
        textDocument.close();
      });

      it('settles with Unix line breaks, as the canvas writes them, and saves the file with its own', () => {
        const save = vi.fn();
        const textDocument = createWindowsRoute(save);

        textDocument.replaceContent('a: 1\nb: 3\n');
        vi.advanceTimersByTime(300);

        expect(textDocument.settledContent).toBe('a: 1\nb: 3\n');
        expect(save).toHaveBeenCalledExactlyOnceWith('k1', 'a: 1\r\nb: 3\r\n');
        textDocument.close();
      });
    });

    it('keeps a replacement apart from typing in the undo history', () => {
      const textDocument = createRoute();
      textDocument.model.pushStackElement();
      textDocument.model.pushEditOperations([], [{ range: new monaco.Range(1, 1, 1, 1), text: 'x' }], () => null);

      textDocument.replaceContent('xa: 1\nb: 3\n');
      void textDocument.model.undo();

      expect(textDocument.model.getValue()).toBe('xa: 1\nb: 2\n');
      textDocument.close();
    });

    it('does nothing when the content is equal', () => {
      const save = vi.fn();
      const textDocument = createRoute(save);
      const changed = vi.fn();
      textDocument.model.onDidChangeContent(changed);

      textDocument.replaceContent('a: 1\nb: 2\n');
      vi.advanceTimersByTime(300);

      expect(changed).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(textDocument.model.canUndo()).toBe(false);
      textDocument.close();
    });
  });

  describe('settling', () => {
    it('settles the content once changes pause, and saves it', () => {
      const save = vi.fn();
      const textDocument = createDocument(save);
      const settled = vi.fn();
      textDocument.subscribeToSettledContent(settled);

      typeText(textDocument, '{ "a": 1 }');
      expect(textDocument.settledContent).toBe('{}');
      vi.advanceTimersByTime(300);

      expect(textDocument.settledContent).toBe('{ "a": 1 }');
      expect(settled).toHaveBeenCalledOnce();
      expect(save).toHaveBeenCalledExactlyOnceWith('k1', '{ "a": 1 }');
      textDocument.close();
    });

    it('settles right away on demand', () => {
      const save = vi.fn();
      const textDocument = createDocument(save);
      const settled = vi.fn();
      textDocument.subscribeToSettledContent(settled);
      typeText(textDocument, '{ "a": 1 }');

      textDocument.settleNow();
      vi.advanceTimersByTime(300);

      expect(textDocument.settledContent).toBe('{ "a": 1 }');
      expect(settled).toHaveBeenCalledOnce();
      expect(save).toHaveBeenCalledOnce();
      textDocument.close();
    });

    it('stops telling a listener once it unsubscribed', () => {
      const textDocument = createDocument();
      const settled = vi.fn();
      const unsubscribe = textDocument.subscribeToSettledContent(settled);

      unsubscribe();
      typeText(textDocument, '{ "a": 1 }');
      vi.advanceTimersByTime(300);

      expect(settled).not.toHaveBeenCalled();
      textDocument.close();
    });
  });
});
