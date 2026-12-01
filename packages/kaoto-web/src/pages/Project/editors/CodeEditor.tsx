import './CodeEditor.scss';

import { Editor, OnMount } from '@monaco-editor/react';
import type * as monaco from 'monaco-editor';
import { FunctionComponent } from 'react';

import { useMonacoTheme } from '../../../hooks/useMonacoTheme';
import { setUpMonaco } from './monaco-setup';

setUpMonaco();

interface CodeEditorProps {
  /** The model of the document; the editor attaches to it and never disposes it */
  model: monaco.editor.ITextModel;
  /** Take the focus once the editor is ready */
  focusOnMount?: boolean;
}

const OPTIONS = { automaticLayout: true, scrollBeyondLastLine: false };

/**
 * Monaco editor for the model of one document, in the light or dark theme of kaoto-web; in the Kaoto style with the
 * background of the canvas.
 *
 * It shows and edits the model, follows its changes and leaves it alive when it closes: the model belongs to its
 * document.
 */
export const CodeEditor: FunctionComponent<CodeEditorProps> = ({ model, focusOnMount = false }) => {
  const theme = useMonacoTheme();

  const handleMount: OnMount = (editor) => {
    if (focusOnMount) editor.focus();
  };

  return (
    <Editor
      wrapperProps={{ className: 'cs--code-editor' }}
      // `Editor` finds the model by its URI, and keeps it when it unmounts
      path={model.uri.toString()}
      keepCurrentModel
      theme={theme}
      options={OPTIONS}
      onMount={handleMount}
    />
  );
};
