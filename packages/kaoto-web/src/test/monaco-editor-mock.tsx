import type { EditorProps } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { ChangeEvent, FunctionComponent, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

/** The model that a `path` names, as `@monaco-editor/react` looks it up; Monaco's models work in jsdom */
const modelAt = (path: string | undefined): monaco.editor.ITextModel | null =>
  path === undefined ? null : monaco.editor.getModel(monaco.Uri.parse(path));

/** The content of a model, following its changes; `undefined` without a model */
const useModelContent = (model: monaco.editor.ITextModel | null): string | undefined => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const listener = model?.onDidChangeContent(onChange);
      return () => listener?.dispose();
    },
    [model],
  );
  return useSyncExternalStore(subscribe, () => model?.getValue());
};

/**
 * Stands in for Monaco's `Editor` from `@monaco-editor/react`, which needs a real browser.
 *
 * All tests of kaoto-web get it through its `vitest-mocks-setup.ts`. It edits the model its `path` names: the text box
 * shows the model's content and follows its changes, and typing is applied to the model. It exposes the language of
 * the model, the theme and `keepCurrentModel` it was given. `onMount` gets an editor whose `focus()` focuses the text
 * box.
 */
export const MonacoEditorMock: FunctionComponent<EditorProps> = ({
  path,
  keepCurrentModel,
  theme,
  onMount,
  wrapperProps,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const model = modelAt(path);
  const modelContent = useModelContent(model);

  useEffect(() => {
    const editor = { focus: () => textareaRef.current?.focus() };
    onMount?.(editor as never, undefined as never);
    // Monaco calls `onMount` once, when the editor is created
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    // As typing in Monaco, an edit that can be undone
    model?.pushEditOperations([], [{ range: model.getFullModelRange(), text: event.target.value }], () => null);
  };

  return (
    <div className={(wrapperProps as { className?: string } | undefined)?.className}>
      <textarea
        ref={textareaRef}
        aria-label="Code"
        data-language={model?.getLanguageId()}
        data-theme={theme}
        data-keep-current-model={keepCurrentModel}
        value={modelContent ?? ''}
        onChange={handleChange}
      />
    </div>
  );
};
