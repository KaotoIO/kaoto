import {
  CanvasLayoutDirection,
  ColorScheme,
  ISettingsModel,
  NodeLabelType,
  NodeToolbarTrigger,
} from '@kaoto/kaoto/models';

import type { ThemeStyle } from '../../types/theme';

/**
 * The settings of kaoto-web: the contract of the editor (`ISettingsModel`) plus what only the web app needs.
 * `themeScheme` is saved and goes out with the settings, but it is not connected to the theme yet.
 */
export interface WebSettingsModel extends ISettingsModel {
  themeScheme: ThemeStyle;
}

/** A part of the settings; `rest` may hold a part of its values as well */
export type SettingsPatch = Partial<Omit<WebSettingsModel, 'rest'>> & { rest?: Partial<WebSettingsModel['rest']> };

/**
 * The names of the settings: the storage keeps one record per key. `settings.model.test.ts` holds the keys in step
 * with `DEFAULT_SETTINGS`.
 */
export const SETTINGS_KEYS = [
  'catalogUrl',
  'runtimeCatalogName',
  'testingCatalogName',
  'nodeLabel',
  'nodeToolbarTrigger',
  'colorScheme',
  'themeScheme',
  'canvasLayoutDirection',
  'rest',
] as const satisfies readonly (keyof WebSettingsModel)[];

export type SettingsKey = (typeof SETTINGS_KEYS)[number];

export const DEFAULT_SETTINGS: WebSettingsModel = {
  /* Empty means the bundled catalog, as in the settings of the editor; `resolveCatalogUrl` fills it in at the fetch */
  catalogUrl: '',
  runtimeCatalogName: '',
  testingCatalogName: '',
  nodeLabel: NodeLabelType.Description,
  nodeToolbarTrigger: NodeToolbarTrigger.onHover,
  colorScheme: ColorScheme.Auto,
  themeScheme: 'kaoto',
  canvasLayoutDirection: CanvasLayoutDirection.SelectInCanvas,
  rest: {
    apicurioRegistryUrl: '',
    customMediaTypes: [],
  },
};

/** The entries of an object without the ones holding `undefined`, so that they do not overwrite a value */
const withoutUndefinedValues = <T extends object>(values: T): Partial<T> =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Partial<T>;

/**
 * The settings with the patch applied, also inside `rest`. Values that are `undefined` in the patch are skipped.
 * Returns a new object and copies the arrays.
 */
export const mergeSettings = (settings: WebSettingsModel, patch: SettingsPatch = {}): WebSettingsModel => {
  const { rest: restPatch = {}, ...settingsPatch } = patch;
  const definedRestPatch = withoutUndefinedValues(restPatch);

  return {
    ...settings,
    ...withoutUndefinedValues(settingsPatch),
    rest: {
      ...settings.rest,
      ...definedRestPatch,
      customMediaTypes: [...(definedRestPatch.customMediaTypes ?? settings.rest.customMediaTypes)],
    },
  };
};

/** The stored settings with the defaults filling every missing value, also inside `rest`. Returns a new object. */
export const withDefaultSettings = (stored: SettingsPatch = {}): WebSettingsModel =>
  mergeSettings(DEFAULT_SETTINGS, stored);
