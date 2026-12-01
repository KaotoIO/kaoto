import { useCallback, useSyncExternalStore } from 'react';

import { TextFileDocument } from '../pages/Project/editors/text-file-document';

const ignoreChanges = () => () => {};

/**
 * The content of a document as of its last pause, following every new one; `undefined` without a document.
 *
 * Changes being typed do not show here until they pause, so a consumer such as the canvas does not parse half-typed
 * code on every key.
 */
export const useSettledContent = (textDocument: TextFileDocument | undefined): string | undefined => {
  const subscribe = useCallback(
    (onSettled: () => void) => textDocument?.subscribeToSettledContent(onSettled) ?? ignoreChanges(),
    [textDocument],
  );
  return useSyncExternalStore(subscribe, () => textDocument?.settledContent);
};
