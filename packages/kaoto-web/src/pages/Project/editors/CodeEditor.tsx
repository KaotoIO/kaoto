import './CodeEditor.scss';

import { Editor, EditorProps, OnMount } from '@monaco-editor/react';
import type * as monaco from 'monaco-editor';
import { FunctionComponent } from 'react';

import { useMonacoTheme } from '../../../hooks/useMonacoTheme';
import { languageForPath } from './language-for-path';
import { setUpMonaco } from './monaco-setup';

setUpMonaco();

/** Edits a document that kaoto-web owns */
interface ModelEditorProps {
  /** The model of the document; the editor attaches to it and never disposes it */
  model: monaco.editor.ITextModel;
  path?: never;
  initialContent?: never;
  onChange?: never;
}

/** Edits a copy of the content; used by the code view of routes until it edits their model (#5069) */
interface ContentEditorProps {
  model?: never;
  /** Path of the file; its extension picks the language */
  path: string;
  initialContent: string;
  onChange: (content: string) => void;
}

type CodeEditorProps = (ModelEditorProps | ContentEditorProps) & {
  /** Take the focus once the editor is ready */
  focusOnMount?: boolean;
};

const OPTIONS = { automaticLayout: true, scrollBeyondLastLine: false };

/** The props that make `Editor` show the model, or the content */
const documentProps = (props: ModelEditorProps | ContentEditorProps): EditorProps => {
  if (props.model) {
    // `Editor` finds the model by its URI, and keeps it when it unmounts
    return { path: props.model.uri.toString(), keepCurrentModel: true };
  }
  const { path, initialContent, onChange } = props;
  return {
    defaultValue: initialContent,
    defaultLanguage: languageForPath(path),
    onChange: (content) => {
      onChange(content ?? '');
    },
  };
};

/**
 * Monaco editor for the content of one file, in the light or dark theme of kaoto-web; in the Kaoto style with the
 * background of the canvas.
 *
 * Given a `model`, it shows and edits that model, follows its changes and leaves it alive when it closes: the model
 * belongs to its document. Given an `initialContent`, it keeps its own copy after the start: later changes of
 * `initialContent` are not shown. Give it a `key` per file to start over with another one.
 */
export const CodeEditor: FunctionComponent<CodeEditorProps> = ({ focusOnMount = false, ...props }) => {
  const theme = useMonacoTheme();

  const handleMount: OnMount = (editor) => {
    if (focusOnMount) editor.focus();
  };

  return (
    <Editor
      wrapperProps={{ className: 'cs--code-editor' }}
      {...documentProps(props)}
      theme={theme}
      options={OPTIONS}
      onMount={handleMount}
    />
  );
};
