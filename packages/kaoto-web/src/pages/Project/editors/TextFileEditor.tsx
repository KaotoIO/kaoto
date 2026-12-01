import { FunctionComponent } from 'react';

import { CodeEditor } from './CodeEditor';
import { TextFileDocument } from './text-file-document';

interface TextFileEditorProps {
  /** The document of the file; the shell opens, saves and closes it */
  textDocument: TextFileDocument;
}

/** Edits a file that has no editor of its own as text, in the model of its document. */
export const TextFileEditor: FunctionComponent<TextFileEditorProps> = ({ textDocument }) => (
  <CodeEditor model={textDocument.model} />
);
