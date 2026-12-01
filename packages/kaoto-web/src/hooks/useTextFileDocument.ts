import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import { OpenFile } from '../pages/Project/editors/open-file';
import { TextFileDocument } from '../pages/Project/editors/text-file-document';
import { useFilesUiStoreApi } from '../store/files/use-files-ui-store';

/**
 * Holds the open document, so that React reads it as an external store: the effect that opens and closes the document
 * tells React about it without setting state in an effect.
 */
class OpenDocumentHolder {
  private textDocument: TextFileDocument | undefined;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): TextFileDocument | undefined => this.textDocument;

  hold(textDocument: TextFileDocument | undefined): void {
    this.textDocument = textDocument;
    this.listeners.forEach((listener) => {
      listener();
    });
  }
}

/**
 * The document of the shown text file: opened when the file is shown, closed when another file is shown or none.
 *
 * Closing saves a pending change, unless the file was deleted: then the change is dropped, so that the file is not
 * written back. A file that moves keeps its document; its language follows the new path.
 *
 * The document is opened in a layout effect, so that it is there before the browser paints the new file.
 *
 * @param file the shown text file, with the content it was read with
 * @param save writes the content of a file; the latest one is used
 * @returns the document of the shown file; `undefined` without a file and until the document of this file is open
 */
export const useTextFileDocument = (
  file: OpenFile | undefined,
  save: (key: string, content: string) => void,
): TextFileDocument | undefined => {
  const store = useFilesUiStoreApi();
  const [holder] = useState(() => new OpenDocumentHolder());

  const saveRef = useRef(save);
  /** The shown file, read when its document opens; later its content lives in the document */
  const fileRef = useRef(file);
  useLayoutEffect(function keepLatestSaveAndFile() {
    saveRef.current = save;
    fileRef.current = file;
  });

  const key = file?.key;
  useLayoutEffect(
    function openDocumentOfShownFile() {
      const shown = fileRef.current;
      if (!shown) return;
      const textDocument = new TextFileDocument({
        key: shown.key,
        path: shown.path,
        content: shown.content,
        save: (fileKey, content) => {
          saveRef.current(fileKey, content);
        },
      });
      holder.hold(textDocument);

      return function closeDocumentOfShownFile() {
        holder.hold(undefined);
        const isFileThere = store.getState().entries.some((entry) => entry.key === textDocument.key);
        if (isFileThere) {
          textDocument.close();
        } else {
          textDocument.discard();
        }
      };
    },
    [key, holder, store],
  );

  const path = file?.path;
  useLayoutEffect(
    function followMoveOfShownFile() {
      if (path !== undefined) holder.getSnapshot()?.followMove(path);
    },
    [path, holder],
  );

  const heldDocument = useSyncExternalStore(holder.subscribe, holder.getSnapshot);
  // Right after another file is shown, the holder may still have the document of the previous one
  return heldDocument?.key === key ? heldDocument : undefined;
};
