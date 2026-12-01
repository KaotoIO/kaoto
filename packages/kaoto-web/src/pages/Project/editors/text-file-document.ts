import * as monaco from 'monaco-editor';

import { changedTextRange } from './changed-text-range';
import { languageForPath } from './language-for-path';
import { setUpMonaco } from './monaco-setup';

// The document creates its model itself, also without an editor: the editor has to find it in the same Monaco, and
// the language services need their workers
setUpMonaco();

/** A line break of any platform */
const LINE_BREAK = /\r\n|\r|\n/g;

/** The text with Unix line breaks */
const withUnixLineBreaks = (text: string): string => text.replace(LINE_BREAK, '\n');

/** How long changes have to pause before the content settles and is saved */
const SETTLE_DELAY_MS = 300;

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
 * The editors only attach to the model and never dispose it. Once changes pause, whoever made them, the content
 * settles: it is saved and handed to those that follow the settled content, such as the canvas. A pending change
 * settles right away when the document closes or the page is left.
 */
export class TextFileDocument {
  readonly key: string;
  readonly model: monaco.editor.ITextModel;
  private readonly save: TextFileDocumentOptions['save'];
  private readonly contentListener: monaco.IDisposable;
  private readonly settledContentListeners = new Set<() => void>();
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private lastSettledContent: string;

  constructor({ key, path, content, save }: TextFileDocumentOptions) {
    this.key = key;
    this.save = save;
    this.lastSettledContent = withUnixLineBreaks(content);
    this.model = monaco.editor.createModel(content, languageForPath(path), textFileUri(key));
    this.contentListener = this.model.onDidChangeContent(this.scheduleSettle);
    globalThis.addEventListener('pagehide', this.settlePendingChange);
  }

  /**
   * The content as of the last pause; the content the document opened with until then. Always with Unix line breaks,
   * as the canvas writes them, so that the canvas recognises its own code whatever line breaks the file has.
   */
  get settledContent(): string {
    return this.lastSettledContent;
  }

  /** Tells `listener` about every new settled content; returns the function that stops it */
  subscribeToSettledContent(listener: () => void): () => void {
    this.settledContentListeners.add(listener);
    return () => {
      this.settledContentListeners.delete(listener);
    };
  }

  /** Ends a pending pause right away: the content settles and is saved */
  settleNow(): void {
    this.settlePendingChange();
  }

  /**
   * Writes `content` as one undo step of its own that changes only what differs, so the cursor and the rest of the
   * text stay where they are; nothing when it is equal. Its line breaks follow those of the file.
   */
  replaceContent(content: string): void {
    const changed = changedTextRange(this.model.getValue(), content.replace(LINE_BREAK, this.model.getEOL()));
    if (!changed) return;

    const start = this.model.getPositionAt(changed.start);
    const end = this.model.getPositionAt(changed.oldEnd);
    const range = new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column);
    this.model.pushStackElement();
    this.model.pushEditOperations([], [{ range, text: changed.text }], () => null);
    this.model.pushStackElement();
  }

  /** The file moved: its language follows the new path */
  followMove(path: string): void {
    monaco.editor.setModelLanguage(this.model, languageForPath(path));
  }

  /** Settles and saves a pending change right away, then disposes the model */
  close(): void {
    this.settlePendingChange();
    this.dispose();
  }

  /** Disposes the model without saving, for a file that no longer exists */
  discard(): void {
    clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
    this.dispose();
  }

  private readonly scheduleSettle = (): void => {
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(this.settlePendingChange, SETTLE_DELAY_MS);
  };

  private readonly settlePendingChange = (): void => {
    if (this.settleTimer === undefined) return;
    clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
    this.lastSettledContent = this.model.getValue(monaco.editor.EndOfLinePreference.LF);
    this.save(this.key, this.model.getValue());
    this.settledContentListeners.forEach((listener) => {
      listener();
    });
  };

  private dispose(): void {
    this.settledContentListeners.clear();
    globalThis.removeEventListener('pagehide', this.settlePendingChange);
    this.contentListener.dispose();
    this.model.dispose();
  }
}
