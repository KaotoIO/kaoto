import { useContext } from 'react';

import { IRuntimeContext, RuntimeContext } from '../providers/runtime.provider';

export const errorMessage = '`useRuntimeContext()` should be called into `RuntimeProvider`';

export function useRuntimeContext(): IRuntimeContext {
  const ctx = useContext(RuntimeContext);
  if (!ctx) throw new Error(errorMessage);
  return ctx;
}
