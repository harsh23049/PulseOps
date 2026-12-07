import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  coordinateTokenRefresh,
  setAccessToken,
  subscribeAuthChannel,
} from '../../../lib/authRefreshCoordinator';
import { registerAuthFailureHandler } from '../../../lib/axios';
import { authApi } from '../services/authApi';
import type { LoginPayload, RegisterPayload, SafeUser } from '../types/auth.types';

interface AuthContextValue {
  user: SafeUser | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  login: (payload: LoginPayload) => Promise<SafeUser>;
  register: (payload: RegisterPayload) => Promise<SafeUser>;
  refreshSession: () => Promise<boolean>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<SafeUser | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);

  const clearSessionState = useCallback(
    (broadcastLogout: boolean) => {
      setAccessToken(null, broadcastLogout);
      setUser(null);
      queryClient.clear();
    },
    [queryClient],
  );

  useEffect(() => {
    registerAuthFailureHandler(() => {
      clearSessionState(false);
    });

    const unsubscribe = subscribeAuthChannel((message) => {
      if (message.type === 'LOGOUT' || message.type === 'REFRESH_FAILED') {
        setUser(null);
        queryClient.clear();
      }
    });

    return () => {
      registerAuthFailureHandler(null);
      unsubscribe();
    };
  }, [clearSessionState, queryClient]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrapSession() {
      try {
        const result = await coordinateTokenRefresh(async () => {
          const data = await authApi.refresh();
          return data.accessToken;
        });

        if (result.status !== 'success' || cancelled) {
          if (!cancelled && result.status === 'terminal_failure') {
            setUser(null);
          }
          return;
        }

        const profile = await authApi.getMe();
        if (!cancelled) {
          setUser(profile);
        }
      } catch {
        if (!cancelled) {
          setAccessToken(null, false);
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setIsInitializing(false);
        }
      }
    }

    void bootstrapSession();

    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(
    async (payload: LoginPayload): Promise<SafeUser> => {
      const data = await authApi.login(payload);
      queryClient.clear();
      setAccessToken(data.accessToken, false);
      setUser(data.user);
      return data.user;
    },
    [queryClient],
  );

  const register = useCallback(
    async (payload: RegisterPayload): Promise<SafeUser> => {
      const data = await authApi.register(payload);
      queryClient.clear();
      setAccessToken(data.accessToken, false);
      setUser(data.user);
      return data.user;
    },
    [queryClient],
  );

  const refreshSession = useCallback(async (): Promise<boolean> => {
    try {
      const result = await coordinateTokenRefresh(async () => {
        const data = await authApi.refresh();
        return data.accessToken;
      });

      if (result.status !== 'success') {
        if (result.status === 'terminal_failure') {
          setUser(null);
        }
        return false;
      }

      const profile = await authApi.getMe();
      setUser(profile);
      return true;
    } catch {
      setAccessToken(null, false);
      setUser(null);
      return false;
    }
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authApi.logout();
    } finally {
      clearSessionState(true);
    }
  }, [clearSessionState]);

  const logoutAll = useCallback(async (): Promise<void> => {
    try {
      await authApi.logoutAll();
    } finally {
      clearSessionState(true);
    }
  }, [clearSessionState]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isInitializing,
      login,
      register,
      refreshSession,
      logout,
      logoutAll,
    }),
    [user, isInitializing, login, register, refreshSession, logout, logoutAll],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
