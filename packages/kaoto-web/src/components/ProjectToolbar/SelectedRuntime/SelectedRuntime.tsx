import './SelectedRuntime.scss';

import { Information } from '@carbon/icons-react';
import { Toggletip, ToggletipActions, ToggletipButton, ToggletipContent, ToggletipLabel } from '@carbon/react';
import { FunctionComponent } from 'react';
import { Link as RouterLink } from 'react-router';

import { useRuntimeContext } from '../../../hooks/useRuntimeContext';
import { CatalogStatus } from '../../../providers/runtime.provider';

const labelFor = (catalogName: string | undefined, catalogStatus: CatalogStatus): string => {
  if (catalogName) return catalogName;
  if (catalogStatus === 'loading') return 'Loading catalogs';
  if (catalogStatus === 'error') return 'Catalogs unavailable';
  return 'No runtime selected';
};

/**
 * Names the catalog the open file uses. It follows the settings and the open file, so it changes when the settings
 * change and when a Citrus test file is opened; it is changed in Settings only.
 */
export const SelectedRuntime: FunctionComponent = () => {
  const { catalogStatus, selectedCatalog } = useRuntimeContext();

  return (
    <div aria-label="Runtime Selector" className="cs--selected-runtime" data-testid="runtime-selector-display">
      <Toggletip className="selected-runtime-toggletip">
        <ToggletipLabel className="selected-runtime-label">
          <span>{labelFor(selectedCatalog?.name, catalogStatus)}</span>
        </ToggletipLabel>

        <ToggletipButton label="Show information">
          <Information />
        </ToggletipButton>

        <ToggletipContent>
          <p>Catalog and version are read-only here. Change them in Settings.</p>
          <ToggletipActions>
            <RouterLink to="/config" className="cds--link">
              Go to Settings
            </RouterLink>
          </ToggletipActions>
        </ToggletipContent>
      </Toggletip>
    </div>
  );
};
