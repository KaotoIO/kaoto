import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as monaco from 'monaco-editor';
import { afterEach, beforeEach, describe, expect, it, Mock, vi } from 'vitest';

import { ViewMode } from '../../../providers/integration-header.provider';
import { stubRouteVisualization } from '../../../stubs/route-visualization-stub';
import { OpenFile } from './open-file';
import { RouteFileEditor } from './RouteFileEditor';
import { TextFileDocument } from './text-file-document';

const MAIN_FLOW = { key: 'main-flow', path: 'integrations/main-flow.camel.yaml', content: '- route:\n    id: main\n' };
const ERROR_HANDLER = {
  key: 'error-handler',
  path: 'integrations/error-handler.camel.yaml',
  content: '- errorHandler: {}\n',
};

const codeEditor = () => screen.queryByRole('textbox', { name: 'Code' });
const canvas = () => screen.getByTestId('route-visualization');

const typeInCodeView = (code: string) => {
  fireEvent.change(codeEditor()!, { target: { value: code } });
};

describe('RouteFileEditor', () => {
  let routeVisualization: ReturnType<typeof stubRouteVisualization>;
  let save: Mock<(key: string, content: string) => void>;
  let documents: TextFileDocument[];

  const openDocument = (file: OpenFile) => {
    const textDocument = new TextFileDocument({ ...file, save });
    documents.push(textDocument);
    return textDocument;
  };

  const renderEditor = (view: ViewMode, file: OpenFile = MAIN_FLOW) => {
    const textDocument = openDocument(file);
    const result = render(<RouteFileEditor file={file} textDocument={textDocument} view={view} />);
    /** `null` renders the editor without a document, as the shell does before the next one is open */
    const rerender = (nextView: ViewMode, nextFile = file, nextDocument: TextFileDocument | null = textDocument) => {
      result.rerender(<RouteFileEditor file={nextFile} textDocument={nextDocument ?? undefined} view={nextView} />);
    };
    return { rerender, textDocument };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    routeVisualization = stubRouteVisualization();
    save = vi.fn();
    documents = [];
  });

  afterEach(() => {
    cleanup();
    documents.forEach((textDocument) => {
      if (!textDocument.model.isDisposed()) textDocument.discard();
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
    // Monaco models are global and the test files share one module graph
    expect(monaco.editor.getModels()).toEqual([]);
  });

  it('shows the code of the file on the canvas and no code editor in the design view', () => {
    renderEditor('design');

    expect(canvas()).toBeVisible();
    expect(canvas()).toHaveAttribute('data-code', MAIN_FLOW.content);
    expect(codeEditor()).not.toBeInTheDocument();
  });

  it('hides the canvas in the code view', () => {
    const view: ViewMode = 'code';
    renderEditor(view);

    expect(canvas()).not.toBeVisible();
  });

  it('keeps the hotkeys of the canvas on in the design view', () => {
    renderEditor('design');

    expect(canvas()).toHaveAttribute('data-hotkeys-disabled', 'false');
  });

  it('turns the hotkeys of the hidden canvas off in the code view, so Delete does not remove its selected step', () => {
    const { rerender } = renderEditor('design');

    rerender('code');
    expect(canvas()).toHaveAttribute('data-hotkeys-disabled', 'true');

    rerender('design');
    expect(canvas()).toHaveAttribute('data-hotkeys-disabled', 'false');
  });

  it('shows the model of the document in the code view', () => {
    renderEditor('code');

    expect(codeEditor()).toHaveValue(MAIN_FLOW.content);
  });

  it('keeps the canvas mounted when switching to the code view and back', () => {
    const { rerender } = renderEditor('design');

    rerender('code');
    rerender('design');

    expect(routeVisualization.mountCount()).toBe(1);
  });

  it('focuses the code editor when the code view opens, so keys go to the code rather than the hidden canvas', () => {
    const { rerender } = renderEditor('design');

    rerender('code');

    expect(codeEditor()).toHaveFocus();
  });

  it('hands the code typed in the code view to the canvas once typing pauses, and saves it', () => {
    renderEditor('code');

    typeInCodeView('- route:\n    id: typed\n');
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(canvas()).toHaveAttribute('data-code', MAIN_FLOW.content);
    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(canvas()).toHaveAttribute('data-code', '- route:\n    id: typed\n');
    expect(save).toHaveBeenCalledExactlyOnceWith('main-flow', '- route:\n    id: typed\n');
  });

  it('hands the code typed just before switching to the design view to the canvas', () => {
    const { rerender } = renderEditor('code');
    typeInCodeView('- route:\n    id: typed\n');

    rerender('design');

    expect(canvas()).toHaveAttribute('data-code', '- route:\n    id: typed\n');
    expect(save).toHaveBeenCalledExactlyOnceWith('main-flow', '- route:\n    id: typed\n');
  });

  it('hands invalid YAML to the canvas as typed', () => {
    const { rerender } = renderEditor('code');
    typeInCodeView('- route: [');

    rerender('design');

    expect(canvas()).toHaveAttribute('data-code', '- route: [');
  });

  it('writes a canvas edit into the model as one undo step', () => {
    const { textDocument } = renderEditor('design');

    routeVisualization.editOnCanvas('- route:\n    id: drawn\n');

    expect(textDocument.model.getValue()).toBe('- route:\n    id: drawn\n');
    void textDocument.model.undo();
    expect(textDocument.model.getValue()).toBe(MAIN_FLOW.content);
  });

  it('saves a canvas edit once changes pause and shows it in the code view', () => {
    const { rerender } = renderEditor('design');

    routeVisualization.editOnCanvas('- route:\n    id: drawn\n');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    rerender('code');

    expect(save).toHaveBeenCalledExactlyOnceWith('main-flow', '- route:\n    id: drawn\n');
    expect(codeEditor()).toHaveValue('- route:\n    id: drawn\n');
  });

  it('writes nothing when the canvas reports the code it was given', () => {
    const { textDocument } = renderEditor('design');

    routeVisualization.editOnCanvas(MAIN_FLOW.content);
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(textDocument.model.canUndo()).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('hands a canvas edit back to the canvas when the design view closes, so an undo in the code view reaches it', () => {
    const { rerender, textDocument } = renderEditor('design');
    routeVisualization.editOnCanvas('- route:\n    id: drawn\n');

    rerender('code');
    void textDocument.model.undo();
    rerender('design');

    // The real canvas re-parses a code only when it differs from the one it had: the edit, then the undo
    const codesGiven = routeVisualization.spy.mock.calls.map(([props]) => props.code);
    expect(codesGiven).toContain('- route:\n    id: drawn\n');
    expect(codesGiven.at(-1)).toBe(MAIN_FLOW.content);
  });

  it('keeps the model and its undo history when switching Code, Design and Code', () => {
    const { rerender, textDocument } = renderEditor('code');
    typeInCodeView('- route:\n    id: typed\n');

    rerender('design');
    rerender('code');

    expect(codeEditor()).toHaveValue('- route:\n    id: typed\n');
    expect(textDocument.model.isDisposed()).toBe(false);
    expect(textDocument.model.canUndo()).toBe(true);
  });

  it('keeps showing the file on the canvas while its document is not open', () => {
    const { rerender } = renderEditor('design');

    rerender('code', ERROR_HANDLER, null);

    expect(canvas()).toHaveAttribute('data-code', ERROR_HANDLER.content);
    expect(codeEditor()).not.toBeInTheDocument();
    expect(routeVisualization.mountCount()).toBe(1);
  });

  it('shows the code of the newly opened file', () => {
    const { rerender } = renderEditor('design');

    rerender('code', ERROR_HANDLER, openDocument(ERROR_HANDLER));

    expect(codeEditor()).toHaveValue(ERROR_HANDLER.content);
  });
});
