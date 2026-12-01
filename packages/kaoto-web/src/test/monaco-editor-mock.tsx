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
 * All tests of kaoto-web get it through its `vitest-mocks-setup.ts`. It shows the content in a text box and exposes
 * the language, the theme and `keepCurrentModel` it was given. `onMount` gets an editor whose `focus()` focuses the
 * text box.
 *
 * With a `path` that names an existing model, it edits that model: the text box shows its content and follows its
 * changes, and typing is applied to the model. Otherwise it shows `defaultValue` and reports what is typed through
 * `onChange`.
 */
export const MonacoEditorMock: FunctionComponent<EditorProps> = ({
  defaultValue,
  defaultLanguage,
  path,
  keepCurrentModel,
  theme,
  onChange,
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
    if (model) {
      model.applyEdits([{ range: model.getFullModelRange(), text: event.target.value }]);
    } else {
      onChange?.(event.target.value, undefined as never);
    }
  };

  return (
    <div className={(wrapperProps as { className?: string } | undefined)?.className}>
      <textarea
        ref={textareaRef}
        aria-label="Code"
        data-language={model?.getLanguageId() ?? defaultLanguage}
        data-theme={theme}
        data-keep-current-model={keepCurrentModel}
        {...(model ? { value: modelContent } : { defaultValue })}
        onChange={handleChange}
      />
    </div>
  );
};
