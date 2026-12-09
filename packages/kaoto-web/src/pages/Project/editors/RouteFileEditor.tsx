import { RouteVisualization } from '@kaoto/kaoto/components';
import { FunctionComponent, useCallback, useLayoutEffect } from 'react';

import { useSettledContent } from '../../../hooks/useSettledContent';
import { ViewMode } from '../../../providers/integration-header.provider';
import { CATALOG_URL } from '../../../services/catalog/catalog-url';
import { CodeEditor } from './CodeEditor';
import { OpenFile } from './open-file';
import { TextFileDocument } from './text-file-document';

interface RouteFileEditorProps {
  /** The shown file, with the content it was read with */
  file: OpenFile;
  /**
   * The document of the file; the shell opens, saves and closes it. `undefined` for the moment after another file is
   * shown and before its document is open: the canvas then shows the file as it was read.
   */
  textDocument: TextFileDocument | undefined;
  view: ViewMode;
}

/**
 * Edits a route file on the canvas (Design) and as code (Code), both through the model of its document.
 *
 * The text is the leading model: the canvas builds its graph from the settled content (so it does not parse half-typed
 * code on every key), and each canvas edit goes back into the model as one undo step that changes only what differs.
 * The code view attaches to the same model, so its content and undo history stay when switching views.
 *
 * The canvas stays mounted in every view and across files, hidden outside Design: re-mounting it would tear down the
 * providers inside RouteVisualization and download the whole Camel catalog again.
 */
export const RouteFileEditor: FunctionComponent<RouteFileEditorProps> = ({ file, textDocument, view }) => {
  const code = useSettledContent(textDocument) ?? file.content;

  const handleCanvasChange = useCallback(
    (newCode: string) => {
      // The canvas also reports the code it was given; an equal content writes nothing
      textDocument?.replaceContent(newCode);
    },
    [textDocument],
  );

  useLayoutEffect(
    function settleWhenViewChanges() {
      // Code typed just before switching shows on the canvas at once, rather than after the pause; and a canvas edit
      // reaches the canvas' `code` before the code view opens, so that an undo there is a change the canvas sees
      textDocument?.settleNow();
    },
    [view, textDocument],
  );

  return (
    <>
      <div className="cs--integration-shell__design" hidden={view !== 'design'}>
        <RouteVisualization
          className="cs--integration-shell__canvas"
          catalogUrl={CATALOG_URL}
          runtimeCatalogName=""
          testingCatalogName=""
          code={code}
          codeChange={handleCanvasChange}
          // The hidden canvas would otherwise delete its selected step on Delete or Backspace pressed anywhere
          hotkeysDisabled={view !== 'design'}
        />
      </div>
      {/* The editor takes the focus, so that typing starts right away */}
      {view === 'code' && textDocument && <CodeEditor model={textDocument.model} focusOnMount />}
    </>
  );
};
