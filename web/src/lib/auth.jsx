import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(getToken()));

  const logout = useCallback(() => { setToken(null); setUser(null); }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!getToken()) return;
    api('/api/auth/me')
      .then((d) => setUser(d.user))
      .catch(() => logout())
      .finally(() => setLoading(false));
  }, [logout]);

  const login = useCallback(async (email, password) => {
    const d = await api('/api/auth/login', { method: 'POST', body: { email, password } });
    setToken(d.token); setUser(d.user);
  }, []);
  const register = useCallback(async (name, email, password) => {
    const d = await api('/api/auth/register', { method: 'POST', body: { name, email, password } });
    setToken(d.token); setUser(d.user);
  }, []);

  // Used after a password reset: the API returns a fresh session
  const signInWithSession = useCallback((token, u) => { setToken(token); setUser(u); }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout, signInWithSession }), [user, loading, login, register, logout, signInWithSession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
