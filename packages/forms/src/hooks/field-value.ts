import { useCallback, useContext } from 'react';

import { ModelContext } from '../providers/ModelProvider';
import { isRawString, safeGetValue } from '../utils';

export const useFieldValue = <T = unknown>(propertyPath: string) => {
  const { model, errors, onPropertyChange, disabled } = useContext(ModelContext);
  const propertyName = propertyPath.replace('#.', '');
  const propertyErrors = errors?.[propertyPath];
  const value = (safeGetValue(model, propertyName) ?? undefined) as T | undefined;

  const isRaw = isRawString(value);

  const onChange = useCallback(
    (newValue: T) => {
      onPropertyChange(propertyName, newValue);
    },
    [onPropertyChange, propertyName],
  );

  return {
    value,
    errors: propertyErrors,
    disabled,
    isRaw,
    onChange,
  };
};
