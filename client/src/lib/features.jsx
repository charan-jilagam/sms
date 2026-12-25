import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

/** Which screens the group owner has switched on for this school. Until the answer arrives, everything is shown. */
const Ctx = createContext({ ready: false, enabled: null, features: [], has: () => true, pathOn: () => true, reload: () => {} });
export const useFeatures = () => useContext(Ctx);

export function FeaturesProvider({ children }) {
  const [state, setState] = useState({ ready: false, enabled: null, features: [] });
  const reload = useCallback(() => api.get('/system/features').then((r) => setState({ ready: true, enabled: r.enabled, features: r.features })).catch(() => setState((s) => ({ ...s, ready: true }))), []);
  useEffect(() => { reload(); }, [reload]);
  const value = useMemo(() => {
    const has = (key) => !state.enabled || state.enabled.includes(key);
    const pathOn = (path) => {
      if (!state.enabled) return true;
      const f = state.features.find((x) => x.paths.some((p) => path === p || path.startsWith(`${p}/`)));
      return !f || state.enabled.includes(f.key);
    };
    return { ...state, has, pathOn, reload };
  }, [state, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
