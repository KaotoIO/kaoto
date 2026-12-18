import { ColorScheme } from '@kaoto/kaoto/models';
import { FunctionComponent, useEffect } from 'react';

import { useSettingsStore } from '../../hooks/useSettingsStore';
import { ThemeSetting } from '../../types/theme';
import { getThemeSettings, setThemeSetting } from '../../utils/theme';

const themeSettingOf = (colorScheme: ColorScheme): ThemeSetting => {
  switch (colorScheme) {
    case ColorScheme.Light:
      return 'light';
    case ColorScheme.Dark:
      return 'dark';
    default:
      return 'system';
  }
};

/**
 * Makes the theme follow the colour scheme of the settings: once they are loaded, and whenever the colour scheme
 * changes. It renders nothing. `setThemeSetting` also writes the cookie that the first paint reads.
 */
export const ColorSchemeApplier: FunctionComponent = () => {
  const isReady = useSettingsStore((state) => state.status === 'ready');
  const colorScheme = useSettingsStore((state) => state.settings.colorScheme);

  useEffect(
    function applyColorSchemeToTheme() {
      if (!isReady) return;
      const themeSetting = themeSettingOf(colorScheme);
      if (getThemeSettings().themeSetting !== themeSetting) setThemeSetting(themeSetting);
    },
    [isReady, colorScheme],
  );

  return null;
};
