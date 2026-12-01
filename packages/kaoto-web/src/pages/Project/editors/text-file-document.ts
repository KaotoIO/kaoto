import * as monaco from 'monaco-editor';

import { languageForPath } from './language-for-path';
import { setUpMonaco } from './monaco-setup';

// The document creates its model itself, also without an editor: the editor has to find it in the same Monaco, and
// the language services need their workers
setUpMonaco();

/** How long changes have to pause before the content is saved */
const SAVE_DELAY_MS = 300;

/**
 * The URI of the model of a file, from the key of its entry in the files store.
 *
 * Not from its path: a model's URI cannot change, and a file that moves keeps its key, so it keeps its model and the
 * undo history in it.
 */
export const textFileUri = (key: string): monaco.Uri => monaco.Uri.from({ scheme: 'kaoto-web', path: `/files/${key}` });

export interface TextFileDocumentOptions {
  /** The key of the file's entry in the files store */
  key: string;
  path: string;
  content: string;
  /** Writes the content of the file; called with the key of this document only */
  save: (key: string, content: string) => void;
}

/**
 * The document of an open file: a Monaco text model that kaoto-web owns, as VS Code owns a `TextDocument`.
 *
 * The editors only attach to the model and never dispose it. Every change of the model is saved once changes pause,
 * whoever made it, and a pending change is saved right away when the document closes or the page is left.
 */
export class TextFileDocument {
  readonly key: string;
  readonly model: monaco.editor.ITextModel;
  private readonly save: TextFileDocumentOptions['save'];
  private readonly contentListener: monaco.IDisposable;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor({ key, path, content, save }: TextFileDocumentOptions) {
    this.key = key;
    this.save = save;
    this.model = monaco.editor.createModel(content, languageForPath(path), textFileUri(key));
    this.contentListener = this.model.onDidChangeContent(this.scheduleSave);
    globalThis.addEventListener('pagehide', this.savePendingChange);
  }

  /** The file moved: its language follows the new path */
  followMove(path: string): void {
    monaco.editor.setModelLanguage(this.model, languageForPath(path));
  }

  /** Saves a pending change right away, then disposes the model */
  close(): void {
    this.savePendingChange();
    this.dispose();
  }

  /** Disposes the model without saving, for a file that no longer exists */
  discard(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.dispose();
  }

  private readonly scheduleSave = (): void => {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(this.savePendingChange, SAVE_DELAY_MS);
  };

  private readonly savePendingChange = (): void => {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.save(this.key, this.model.getValue());
  };

  private dispose(): void {
    globalThis.removeEventListener('pagehide', this.savePendingChange);
    this.contentListener.dispose();
    this.model.dispose();
  }
}
