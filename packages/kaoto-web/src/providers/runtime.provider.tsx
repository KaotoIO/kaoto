import { CatalogLibrary, CatalogLibraryEntry } from '@kaoto/camel-catalog/types';
import { createContext, FunctionComponent, PropsWithChildren, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';

import { ErrorState } from '../components/ErrorState/ErrorState';
import { LoadingState } from '../components/LoadingState/LoadingState';
import { useSettingsStore, useSettingsStoreApi } from '../hooks/useSettingsStore';
import { filePathFromSplat } from '../routes/file-url';
import { fetchCatalogLibrary } from '../services/catalog/catalog-library';
import { resolveSelectedCatalog, selectableCatalogsFor } from '../services/catalog/catalog-selection';
import { resolveCatalogUrl } from '../services/catalog/catalog-url';
import { getFileType } from '../services/files/stored-file';

export type CatalogStatus = 'loading' | 'ready' | 'error';

export interface IRuntimeContext {
  basePath: string;
  catalogLibrary: CatalogLibrary | undefined;
  catalogStatus: CatalogStatus;
  /**
   * The catalog the open file uses: the one with the saved testing name for a test file, the saved runtime name for any
   * other; else the default one. `undefined` while the catalogs load or when none fits.
   */
  selectedCatalog: CatalogLibraryEntry | undefined;
}

export const RuntimeContext = createContext<IRuntimeContext | undefined>(undefined);

/** What the fetch of a catalog URL ended with; the library is missing when it failed */
interface CatalogFetchResult {
  catalogUrl: string;
  library: CatalogLibrary | undefined;
}

const catalogStatusOf = (result: CatalogFetchResult | undefined): CatalogStatus => {
  if (!result) return 'loading';
  return result.library ? 'ready' : 'error';
};

const basePathOf = (catalogUrl: string): string => catalogUrl.substring(0, catalogUrl.lastIndexOf('/'));

/**
 * Provides the catalogs and the selected runtime, from the settings.
 *
 * It is the gate of the settings: it shows a loading state while they load and an error with a retry when they cannot be
 * loaded. The catalogs themselves load in the background, so that the files do not wait for them.
 */
export const RuntimeProvider: FunctionComponent<PropsWithChildren> = ({ children }) => {
  const settingsStore = useSettingsStoreApi();
  const settingsStatus = useSettingsStore((state) => state.status);
  const settingsError = useSettingsStore((state) => state.error);
  const savedCatalogUrl = useSettingsStore((state) => state.settings.catalogUrl);
  const catalogUrl = resolveCatalogUrl(savedCatalogUrl);
  const runtimeCatalogName = useSettingsStore((state) => state.settings.runtimeCatalogName);
  const testingCatalogName = useSettingsStore((state) => state.settings.testingCatalogName);
  // This provider sits above the files store, so the open file comes from the URL
  const isTestFile = getFileType(filePathFromSplat(useParams()['*']) ?? '') === 'integration-test';

  const [fetchResult, setFetchResult] = useState<CatalogFetchResult>();

  useEffect(
    function fetchCatalogLibraryOfSettings() {
      if (settingsStatus !== 'ready') return;
      const controller = new AbortController();
      fetchCatalogLibrary(catalogUrl, controller.signal).then(
        (library) => {
          if (!controller.signal.aborted) setFetchResult({ catalogUrl, library });
        },
        () => {
          if (!controller.signal.aborted) setFetchResult({ catalogUrl, library: undefined });
        },
      );
      return () => {
        controller.abort();
      };
    },
    [settingsStatus, catalogUrl],
  );

  // The result of an earlier URL does not count: the catalogs of the current one are loading
  const currentFetchResult = fetchResult?.catalogUrl === catalogUrl ? fetchResult : undefined;
  const catalogLibrary = currentFetchResult?.library;
  const catalogStatus = catalogStatusOf(currentFetchResult);

  const catalogs = catalogLibrary?.definitions;
  const selectableCatalogs = useMemo(() => selectableCatalogsFor(catalogs ?? [], isTestFile), [catalogs, isTestFile]);
  const savedCatalogName = isTestFile ? testingCatalogName : runtimeCatalogName;
  const selectedCatalog = useMemo(
    () => resolveSelectedCatalog(selectableCatalogs, savedCatalogName, isTestFile),
    [selectableCatalogs, savedCatalogName, isTestFile],
  );

  const basePath = basePathOf(catalogUrl);
  const value = useMemo(
    () => ({ basePath, catalogLibrary, catalogStatus, selectedCatalog }),
    [basePath, catalogLibrary, catalogStatus, selectedCatalog],
  );

  const retryLoadingSettings = () => {
    void settingsStore.getState().load();
  };

  if (settingsStatus === 'loading') {
    return <LoadingState fullPage description="Loading settings" data-testid="settings-loading" />;
  }
  if (settingsStatus === 'error') {
    return (
      <ErrorState
        title="The settings could not be loaded"
        message={settingsError?.message ?? ''}
        onRetry={retryLoadingSettings}
      />
    );
  }

  return <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>;
};
