/**
 * Stalled-alert count for the nav badge. Recruiter-only (the endpoint is too).
 * Refreshes on login, every minute, when the tab regains focus, and whenever
 * a page calls refresh() after changing something that affects stalls.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { alertsApi } from '../api/endpoints';
import { useAuth } from './AuthContext';

const AlertsContext = createContext({ count: 0, refresh: () => {} });
const POLL_MS = 60_000;

export function AlertsProvider({ children }) {
  const { isRecruiter } = useAuth();
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!isRecruiter) return setCount(0);
    try {
      setCount((await alertsApi.list()).count);
    } catch {
      /* badge is best-effort; pages surface their own errors */
    }
  }, [isRecruiter]);

  useEffect(() => {
    refresh();
    if (!isRecruiter) return undefined;
    const timer = setInterval(refresh, POLL_MS);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [isRecruiter, refresh]);

  const value = useMemo(() => ({ count, setCount, refresh }), [count, refresh]);
  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>;
}

export const useAlerts = () => useContext(AlertsContext);
