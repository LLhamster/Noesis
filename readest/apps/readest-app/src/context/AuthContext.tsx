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
  getReadingAssistantSession,
  logoutReadingAssistant,
  READING_ASSISTANT_SESSION_EVENT,
  validateReadingAssistantSession,
  type ReadingAssistantRole,
  type ReadingAssistantSession,
} from '@/services/readingAssistant/client';
import { usePersonalShelfStore } from '@/store/personalShelfStore';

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
    return getReadingAssistantSession()?.token ?? null;
  });

  const [user, setUser] = useState<AuthUser | null>(() => {
    if (typeof window === 'undefined') return null;
    const raSession = getReadingAssistantSession();
    return raSession ? sessionToAuthUser(raSession) : null;
  });

  const applySession = useCallback((session: ReadingAssistantSession | null) => {
    if (session) {
      const mappedUser = sessionToAuthUser(session);
      posthog.identify(mappedUser.id);
      setToken(session.token);
      setUser(mappedUser);
    } else {
      setToken(null);
      setUser(null);
    }
    usePersonalShelfStore.getState().hydrateFromCache();
  }, []);

  useEffect(() => {
    const handleSessionEvent = (event: Event) => {
      const detail = (event as CustomEvent<ReadingAssistantSession | null>).detail ?? null;
      applySession(detail);
    };
    const handleStorage = () => {
      applySession(getReadingAssistantSession());
    };
    window.addEventListener(READING_ASSISTANT_SESSION_EVENT, handleSessionEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(READING_ASSISTANT_SESSION_EVENT, handleSessionEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, [applySession]);

  useEffect(() => {
    const existing = getReadingAssistantSession();
    if (!existing) {
      applySession(null);
      return;
    }
    let active = true;
    const syncSession = () => {
      void validateReadingAssistantSession()
        .then((validated) => {
          if (!active) return;
          applySession(validated);
        })
        .catch(() => {
          // Keep cached session if server is temporarily unreachable.
        });
    };
    syncSession();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && getReadingAssistantSession()) {
        syncSession();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [applySession]);

  const login = useCallback((newToken: string, newUser: AuthUser) => {
    setToken(newToken);
    setUser(newUser);
  }, []);

  const logout = useCallback(() => {
    void logoutReadingAssistant();
    setToken(null);
    setUser(null);
    usePersonalShelfStore.getState().hydrateFromCache();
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
