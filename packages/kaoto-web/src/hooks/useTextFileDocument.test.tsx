import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import * as monaco from 'monaco-editor';
import { FunctionComponent, PropsWithChildren, StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OpenFile } from '../pages/Project/editors/open-file';
import { TextFileDocument, textFileUri } from '../pages/Project/editors/text-file-document';
import { FilesUiStoreProvider } from '../store/files/FilesUiStoreProvider';
import { useFilesUiStoreApi } from '../store/files/use-files-ui-store';
import { InMemoryStorage } from '../stubs/in-memory-storage';
import { useTextFileDocument } from './useTextFileDocument';

const CONTENTS: Record<string, string> = { 'resources/schema.json': '{}', 'resources/notes.txt': 'notes' };

/** Replaces the whole content, as typing in the editor would */
const typeText = (textDocument: TextFileDocument | undefined, text: string) => {
  textDocument!.model.applyEdits([{ range: textDocument!.model.getFullModelRange(), text }]);
};

interface HookProps {
  file: OpenFile | undefined;
  save: (key: string, content: string) => void;
}

const renderDocumentHook = async ({ strict = false } = {}) => {
  const storage = new InMemoryStorage(
    Object.entries(CONTENTS).map(([path, content]) => ({ kind: 'file' as const, path, content })),
  );
  const Wrapper: FunctionComponent<PropsWithChildren> = ({ children }) => {
    const ui = <FilesUiStoreProvider storage={storage}>{children}</FilesUiStoreProvider>;
    return strict ? <StrictMode>{ui}</StrictMode> : ui;
  };
  const save = vi.fn();
  const view = renderHook<
    { textDocument: TextFileDocument | undefined; store: ReturnType<typeof useFilesUiStoreApi> },
    HookProps
  >(
    ({ file, save: saveFile }) => ({
      textDocument: useTextFileDocument(file, saveFile),
      store: useFilesUiStoreApi(),
    }),
    { wrapper: Wrapper, initialProps: { file: undefined, save } },
  );
  await waitFor(() => {
    expect(view.result.current.store.getState().status).toBe('ready');
  });
  /** The open file at the path, with the content it was read with */
  const fileAt = (path: string): OpenFile => {
    const entry = view.result.current.store.getState().entries.find((candidate) => candidate.path === path)!;
    return { key: entry.key, path, content: CONTENTS[path] };
  };
  return { ...view, save, fileAt };
};

describe('useTextFileDocument', () => {
  afterEach(() => {
    cleanup();
    // Monaco models are global and the test files share one module graph
    expect(monaco.editor.getModels()).toEqual([]);
  });

  it('opens the document of the shown file', async () => {
    const { result, rerender, save, fileAt } = await renderDocumentHook();
    const schema = fileAt('resources/schema.json');

    rerender({ file: schema, save });

    expect(result.current.textDocument?.key).toBe(schema.key);
    expect(result.current.textDocument?.model.getValue()).toBe('{}');
    expect(monaco.editor.getModels()).toEqual([result.current.textDocument?.model]);
  });

  it('opens no document without a file', async () => {
    const { result } = await renderDocumentHook();

    expect(result.current.textDocument).toBeUndefined();
    expect(monaco.editor.getModels()).toEqual([]);
  });

  it('closes the document of the previous file and opens the next one', async () => {
    const { result, rerender, save, fileAt } = await renderDocumentHook();
    rerender({ file: fileAt('resources/schema.json'), save });
    const previous = result.current.textDocument!;
    const notes = fileAt('resources/notes.txt');

    rerender({ file: notes, save });

    expect(previous.model.isDisposed()).toBe(true);
    expect(result.current.textDocument?.key).toBe(notes.key);
    expect(monaco.editor.getModels().map((model) => model.uri.toString())).toEqual([textFileUri(notes.key).toString()]);
  });

  it('keeps the document and updates its language when the file moves', async () => {
    const { result, rerender, save, fileAt } = await renderDocumentHook();
    const schema = fileAt('resources/schema.json');
    rerender({ file: schema, save });
    const textDocument = result.current.textDocument;

    rerender({ file: { ...schema, path: 'resources/schema.txt' }, save });

    expect(result.current.textDocument).toBe(textDocument);
    expect(textDocument?.model.getLanguageId()).toBe('plaintext');
  });

  it('saves a pending change when the file closes', async () => {
    const { result, rerender, save, fileAt } = await renderDocumentHook();
    const schema = fileAt('resources/schema.json');
    rerender({ file: schema, save });
    typeText(result.current.textDocument, '{ "a": 1 }');

    rerender({ file: undefined, save });

    expect(save).toHaveBeenCalledExactlyOnceWith(schema.key, '{ "a": 1 }');
    expect(result.current.textDocument).toBeUndefined();
  });

  it('discards the document without saving when its file was deleted', async () => {
    const { result, rerender, save, fileAt } = await renderDocumentHook();
    const schema = fileAt('resources/schema.json');
    rerender({ file: schema, save });
    typeText(result.current.textDocument, '{ "a": 1 }');

    await act(() => result.current.store.getState().removeFile(schema.key));
    rerender({ file: undefined, save });

    expect(save).not.toHaveBeenCalled();
    expect(monaco.editor.getModels()).toEqual([]);
  });

  it('uses the latest save callback', async () => {
    const { result, rerender, save, fileAt } = await renderDocumentHook();
    const schema = fileAt('resources/schema.json');
    rerender({ file: schema, save });
    const laterSave = vi.fn();
    rerender({ file: schema, save: laterSave });
    typeText(result.current.textDocument, '{ "a": 1 }');

    rerender({ file: undefined, save: laterSave });

    expect(save).not.toHaveBeenCalled();
    expect(laterSave).toHaveBeenCalledExactlyOnceWith(schema.key, '{ "a": 1 }');
  });

  it('leaves one model in StrictMode', async () => {
    const { result, rerender, save, fileAt } = await renderDocumentHook({ strict: true });
    const schema = fileAt('resources/schema.json');

    rerender({ file: schema, save });

    expect(result.current.textDocument?.model.isDisposed()).toBe(false);
    expect(monaco.editor.getModels()).toEqual([result.current.textDocument?.model]);
  });
});
