import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import * as monaco from 'monaco-editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mockSystemColorScheme } from '../../../test/system-color-scheme';
import { setThemeSetting } from '../../../utils/theme';
import { CodeEditor } from './CodeEditor';
import { textFileUri } from './text-file-document';

describe('CodeEditor', () => {
  beforeEach(() => {
    mockSystemColorScheme(false);
    document.documentElement.dataset.themeSetting = 'light';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.themeSetting;
    delete document.documentElement.dataset.themeStyle;
  });

  it.each([
    ['integrations/orders.camel.yaml', 'yaml'],
    ['integrations/legacy-route.xml', 'xml'],
    ['notes.txt', 'plaintext'],
  ])('opens %s as %s', (path, language) => {
    render(<CodeEditor path={path} initialContent="" onChange={vi.fn()} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-language', language);
  });

  it('shows the initial content', () => {
    render(<CodeEditor path="a.json" initialContent='{ "a": 1 }' onChange={vi.fn()} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('{ "a": 1 }');
  });

  it('reports the edited content', async () => {
    const onChange = vi.fn();
    render(<CodeEditor path="a.txt" initialContent="ab" onChange={onChange} />);

    await userEvent.type(screen.getByRole('textbox', { name: 'Code' }), 'c');

    expect(onChange).toHaveBeenLastCalledWith('abc');
  });

  it.each([
    { themeSetting: 'light', theme: 'vs' },
    { themeSetting: 'dark', theme: 'vs-dark' },
  ])('uses the $theme theme for the $themeSetting setting', ({ themeSetting, theme }) => {
    document.documentElement.dataset.themeSetting = themeSetting;

    render(<CodeEditor path="a.txt" initialContent="" onChange={vi.fn()} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-theme', theme);
  });

  it('uses the theme with the background of the canvas in the Kaoto style', () => {
    document.documentElement.dataset.themeStyle = 'kaoto';
    document.documentElement.dataset.themeSetting = 'dark';

    render(<CodeEditor path="a.txt" initialContent="" onChange={vi.fn()} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-theme', 'kaoto-vs-dark');
  });

  it('follows a change of the theme while it is open', () => {
    render(<CodeEditor path="a.txt" initialContent="" onChange={vi.fn()} />);

    act(() => {
      setThemeSetting('dark');
    });

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-theme', 'vs-dark');
  });

  describe('with a model', () => {
    let model: monaco.editor.ITextModel;

    beforeEach(() => {
      model = monaco.editor.createModel('{ "a": 1 }', 'json', textFileUri('k1'));
    });

    afterEach(() => {
      model.dispose();
    });

    it('shows the content and the language of the model', () => {
      render(<CodeEditor model={model} />);

      const editor = screen.getByRole('textbox', { name: 'Code' });
      expect(editor).toHaveValue('{ "a": 1 }');
      expect(editor).toHaveAttribute('data-language', 'json');
    });

    it('writes what is typed into the model', async () => {
      render(<CodeEditor model={model} />);

      await userEvent.type(screen.getByRole('textbox', { name: 'Code' }), 'x');

      expect(model.getValue()).toBe('{ "a": 1 }x');
    });

    it('shows a change made to the model while it is open', () => {
      render(<CodeEditor model={model} />);

      act(() => {
        model.applyEdits([{ range: model.getFullModelRange(), text: 'changed' }]);
      });

      expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('changed');
    });

    it('keeps the model when it closes', () => {
      const { unmount } = render(<CodeEditor model={model} />);
      expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-keep-current-model', 'true');

      unmount();

      expect(model.isDisposed()).toBe(false);
    });

    it('takes a model or a content, never both', () => {
      // @ts-expect-error the content would be ignored next to a model
      render(<CodeEditor model={model} initialContent="ignored" />);

      expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('{ "a": 1 }');
    });
  });
});
