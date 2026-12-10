import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi } from '../api/endpoints';
import { setUnauthorizedHandler, tokenStore } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // 'checking' while a stored token is being validated on first load.
  const [status, setStatus] = useState(tokenStore.get() ? 'checking' : 'ready');

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStore.get()) return;
    authApi
      .me()
      .then(({ user: me }) => setUser(me))
      .catch(() => tokenStore.clear())
      .finally(() => setStatus('ready'));
  }, [logout]);

  const login = useCallback(async (email, password) => {
    const { token, user: me } = await authApi.login(email, password);
    tokenStore.set(token);
    setUser(me);
    return me;
  }, []);

  const value = useMemo(
    () => ({ user, status, login, logout, isRecruiter: user?.role === 'RECRUITER' }),
    [user, status, login, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
