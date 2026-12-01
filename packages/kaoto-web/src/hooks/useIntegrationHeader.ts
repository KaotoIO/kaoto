import { useContext } from 'react';

import { IIntegrationHeaderContext, IntegrationHeaderContext } from '../providers/integration-header.provider';

export const useIntegrationHeader = (): IIntegrationHeaderContext | null => {
  return useContext(IntegrationHeaderContext);
};
