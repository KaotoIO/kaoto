import { ColorScheme } from '@kaoto/kaoto/models';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSettingsStore, useSettingsStoreApi } from '../../hooks/useSettingsStore';
import { SettingsProvider } from '../../providers/settings.provider';
import { InMemorySettingsAdapter } from '../../stubs/in-memory-settings-adapter';
import { mockSystemColorScheme } from '../../test/system-color-scheme';
import { getThemeSettings, setThemeSetting, subscribeToDarkTheme } from '../../utils/theme';
import { ColorSchemeApplier } from './ColorSchemeApplier';

const clearState = () => {
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
  delete document.documentElement.dataset.themeSetting;
  document.documentElement.classList.remove('pf-v6-theme-dark');
};

/** Shows when the settings are loaded, and lets a test change the colour scheme */
const Controls = ({ colorScheme }: { colorScheme: ColorScheme }) => {
  const store = useSettingsStoreApi();
  const status = useSettingsStore((state) => state.status);
  return (
    <>
      <p data-testid="status">{status}</p>
      <button disabled={status !== 'ready'} onClick={() => void store.getState().update({ colorScheme })}>
        change
      </button>
    </>
  );
};

const renderApplier = (initialColorScheme: ColorScheme, nextColorScheme = ColorScheme.Light) =>
  render(
    <SettingsProvider adapter={new InMemorySettingsAdapter({ colorScheme: initialColorScheme })}>
      <ColorSchemeApplier />
      <Controls colorScheme={nextColorScheme} />
    </SettingsProvider>,
  );

describe('ColorSchemeApplier', () => {
  beforeEach(() => {
    clearState();
    mockSystemColorScheme(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearState();
  });

  it('applies the saved colour scheme once the settings are loaded', async () => {
    renderApplier(ColorScheme.Dark);

    await waitFor(() => {
      expect(document.documentElement.dataset.themeSetting).toBe('dark');
    });
    expect(getThemeSettings().themeSetting).toBe('dark');
  });

  it('turns auto into the system theme setting', async () => {
    setThemeSetting('dark');

    renderApplier(ColorScheme.Auto);

    await waitFor(() => {
      expect(document.documentElement.dataset.themeSetting).toBe('system');
    });
  });

  it('follows the colour scheme when it changes', async () => {
    renderApplier(ColorScheme.Dark, ColorScheme.Light);
    await waitFor(() => {
      expect(document.documentElement.dataset.themeSetting).toBe('dark');
    });

    await userEvent.click(screen.getByRole('button', { name: 'change' }));

    await waitFor(() => {
      expect(document.documentElement.dataset.themeSetting).toBe('light');
    });
    expect(getThemeSettings().themeSetting).toBe('light');
  });

  it('does not set the theme again when it already matches', async () => {
    setThemeSetting('dark');
    const onThemeChange = vi.fn();
    const unsubscribe = subscribeToDarkTheme(onThemeChange);

    renderApplier(ColorScheme.Dark);
    await screen.findByText('ready');

    expect(onThemeChange).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('leaves the theme alone while the settings load', async () => {
    setThemeSetting('dark');
    const adapter = new InMemorySettingsAdapter({ colorScheme: ColorScheme.Light });
    const { release } = adapter.delayReads();
    render(
      <SettingsProvider adapter={adapter}>
        <ColorSchemeApplier />
        <Controls colorScheme={ColorScheme.Light} />
      </SettingsProvider>,
    );

    expect(document.documentElement.dataset.themeSetting).toBe('dark');

    release();
    await waitFor(() => {
      expect(document.documentElement.dataset.themeSetting).toBe('light');
    });
  });
});
