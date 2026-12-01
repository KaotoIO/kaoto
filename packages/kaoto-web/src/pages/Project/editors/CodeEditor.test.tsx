import { act, cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import * as monaco from 'monaco-editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mockSystemColorScheme } from '../../../test/system-color-scheme';
import { setThemeSetting } from '../../../utils/theme';
import { CodeEditor } from './CodeEditor';
import { languageForPath } from './language-for-path';
import { textFileUri } from './text-file-document';

/** A model for a file at `path`, in the language of its extension, as a document creates it */
const createModel = (path: string, content = '') =>
  monaco.editor.createModel(content, languageForPath(path), textFileUri(path));

describe('CodeEditor', () => {
  beforeEach(() => {
    mockSystemColorScheme(false);
    document.documentElement.dataset.themeSetting = 'light';
  });

  afterEach(() => {
    cleanup();
    monaco.editor.getModels().forEach((model) => {
      model.dispose();
    });
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.themeSetting;
    delete document.documentElement.dataset.themeStyle;
  });

  it.each([
    ['integrations/orders.camel.yaml', 'yaml'],
    ['integrations/legacy-route.xml', 'xml'],
    ['notes.txt', 'plaintext'],
  ])('shows %s in the language %s of its model', (path, language) => {
    render(<CodeEditor model={createModel(path)} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-language', language);
  });

  it('shows the content of the model', () => {
    render(<CodeEditor model={createModel('a.json', '{ "a": 1 }')} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('{ "a": 1 }');
  });

  it('writes what is typed into the model', async () => {
    const model = createModel('a.json', '{ "a": 1 }');
    render(<CodeEditor model={model} />);

    await userEvent.type(screen.getByRole('textbox', { name: 'Code' }), 'x');

    expect(model.getValue()).toBe('{ "a": 1 }x');
  });

  it('shows a change made to the model while it is open', () => {
    const model = createModel('a.json', '{ "a": 1 }');
    render(<CodeEditor model={model} />);

    act(() => {
      model.applyEdits([{ range: model.getFullModelRange(), text: 'changed' }]);
    });

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('changed');
  });

  it('tells the editor to keep the model when it closes', () => {
    render(<CodeEditor model={createModel('a.json')} />);

    // The real editor disposes its model on unmount unless it is told to keep it
    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-keep-current-model', 'true');
  });

  it.each([
    { themeSetting: 'light', theme: 'vs' },
    { themeSetting: 'dark', theme: 'vs-dark' },
  ])('uses the $theme theme for the $themeSetting setting', ({ themeSetting, theme }) => {
    document.documentElement.dataset.themeSetting = themeSetting;

    render(<CodeEditor model={createModel('a.txt')} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-theme', theme);
  });

  it('uses the theme with the background of the canvas in the Kaoto style', () => {
    document.documentElement.dataset.themeStyle = 'kaoto';
    document.documentElement.dataset.themeSetting = 'dark';

    render(<CodeEditor model={createModel('a.txt')} />);

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-theme', 'kaoto-vs-dark');
  });

  it('follows a change of the theme while it is open', () => {
    render(<CodeEditor model={createModel('a.txt')} />);

    act(() => {
      setThemeSetting('dark');
    });

    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('data-theme', 'vs-dark');
  });
});
