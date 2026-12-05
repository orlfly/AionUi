import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { mutate } from 'swr';
import { AUTH_NEEDS_LOGIN_EVENT, setAuthToken } from '@/common/adapter/httpBridge';
import { fetchKaneoSession } from '@/renderer/services/kaneo/kaneoAuth';

type AuthStatus = 'checking' | 'authenticated' | 'unauthenticated';

export interface AuthUser {
  id: string;
  username: string;
  systemRole: 'admin' | 'user';
  isAdmin: boolean;
}

interface AuthContextValue {
  ready: boolean;
  user: AuthUser | null;
  status: AuthStatus;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function fetchCurrentUser(signal?: AbortSignal): Promise<AuthUser | null> {
  try {
    const session = await fetchKaneoSession();
    if (!session.authenticated || !session.identity) {
      return null;
    }
    const systemRole = session.identity.systemRole ?? session.identity.system_role ?? 'user';
    return {
      id: session.identity.userId,
      username: session.identity.username,
      systemRole,
      isAdmin: systemRole === 'admin',
    };
  } catch (error) {
    if (signal?.aborted) return null;
    console.error('Failed to fetch current user:', error);
  }

  return null;
}

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [ready, setReady] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('checking');

    const currentUser = await fetchCurrentUser(controller.signal);
    if (currentUser) {
      setUser(currentUser);
      setStatus('authenticated');
    } else {
      setUser(null);
      setStatus('unauthenticated');
    }
    setReady(true);
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      abortRef.current?.abort();
    };
  }, [refresh]);

  useEffect(() => {
    const onNeedsLogin = () => {
      abortRef.current?.abort();
      setAuthToken(null);
      setUser(null);
      setStatus('unauthenticated');
      setReady(true);
      void mutate(() => true, undefined, { revalidate: false });
    };
    window.addEventListener(AUTH_NEEDS_LOGIN_EVENT, onNeedsLogin);
    return () => window.removeEventListener(AUTH_NEEDS_LOGIN_EVENT, onNeedsLogin);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      user,
      status,
      refresh,
    }),
    [ready, refresh, status, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
