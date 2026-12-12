'use client';

import {
  createContext,
  useState,
  useContext,
  useCallback,
  useMemo,
  ReactNode,
  useEffect,
} from 'react';
import type { User } from '@supabase/supabase-js';
import posthog from 'posthog-js';
import {
  clearReadingAssistantSession,
  getReadingAssistantSession,
  validateReadingAssistantSession,
  type ReadingAssistantRole,
  type ReadingAssistantSession,
} from '@/services/readingAssistant/client';

export type AuthUser = User & {
  username?: string;
  raRole?: ReadingAssistantRole;
};

interface AuthContextType {
  token: string | null;
  user: AuthUser | null;
  role: ReadingAssistantRole | null;
  isAdmin: boolean;
  login: (token: string, user: AuthUser) => void;
  logout: () => void;
  refresh: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const sessionToAuthUser = (session: ReadingAssistantSession): AuthUser => {
  const role: ReadingAssistantRole = session.role ?? 'USER';
  return {
    id: String(session.userId),
    username: session.username,
    raRole: role,
    role,
    email: session.username,
    app_metadata: { provider: 'reading-assistant', role },
    user_metadata: {
      full_name: session.username,
      name: session.username,
      role,
    },
    aud: 'authenticated',
    created_at: '',
  };
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [token, setToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const raSession = getReadingAssistantSession();
    if (raSession) return raSession.token;
    return localStorage.getItem('token');
  });

  const [user, setUser] = useState<AuthUser | null>(() => {
    if (typeof window === 'undefined') return null;
    const raSession = getReadingAssistantSession();
    if (raSession) return sessionToAuthUser(raSession);
    const userJson = localStorage.getItem('user');
    try {
      return userJson ? (JSON.parse(userJson) as AuthUser) : null;
    } catch {
      return null;
    }
  });

  const applySession = useCallback((session: ReadingAssistantSession | null) => {
    if (session) {
      const mappedUser = sessionToAuthUser(session);
      localStorage.setItem('token', session.token);
      localStorage.setItem('user', JSON.stringify(mappedUser));
      posthog.identify(mappedUser.id);
      setToken(session.token);
      setUser(mappedUser);
    } else {
      localStorage.removeItem('token');
      localStorage.removeItem('refresh_token');
      localStorage.removeItem('user');
      setToken(null);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    const existing = getReadingAssistantSession();
    if (!existing) return;
    let active = true;
    void validateReadingAssistantSession()
      .then((validated) => {
        if (!active) return;
        applySession(validated);
      })
      .catch(() => {
        // Keep cached session if server is temporarily unreachable.
      });
    return () => {
      active = false;
    };
  }, [applySession]);

  const login = useCallback((newToken: string, newUser: AuthUser) => {
    setToken(newToken);
    setUser(newUser);
    localStorage.setItem('token', newToken);
    localStorage.setItem('user', JSON.stringify(newUser));
  }, []);

  const logout = useCallback(() => {
    clearReadingAssistantSession();
    localStorage.removeItem('token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
    setToken(null);
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const validated = await validateReadingAssistantSession();
      applySession(validated);
    } catch {
      // Keep current state when offline.
    }
  }, [applySession]);

  const role: ReadingAssistantRole | null = user
    ? user.raRole ?? (user.role === 'ADMIN' ? 'ADMIN' : 'USER')
    : null;
  const isAdmin = role === 'ADMIN';

  const value = useMemo(
    () => ({ token, user, role, isAdmin, login, logout, refresh }),
    [token, user, role, isAdmin, login, logout, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
