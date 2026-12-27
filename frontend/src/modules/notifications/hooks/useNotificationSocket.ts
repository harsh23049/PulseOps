import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken, subscribeAccessTokenChange } from '../../../lib/authRefreshCoordinator';
import { useAuth } from '../../auth/context/AuthContext';

function resolveSocketOrigin(): string {
  const apiUrl = import.meta.env.VITE_API_URL;
  if (apiUrl && /^https?:\/\//.test(apiUrl)) {
    try {
      return new URL(apiUrl).origin;
    } catch {
      return window.location.origin;
    }
  }
  return window.location.origin;
}

export function useNotificationSocket(): void {
  const { isAuthenticated, user } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    let currentToken = getAccessToken();
    if (!isAuthenticated || !user || !currentToken) {
      return;
    }

    const socket: Socket = io(resolveSocketOrigin(), {
      auth: { token: currentToken },
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    const syncNotifications = () => {
      void queryClient.invalidateQueries({ queryKey: ['incidents'] });
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      void queryClient.invalidateQueries({ queryKey: ['checks'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
    };

    const handleConnectError = () => {
      const latestToken = getAccessToken();
      if (latestToken && latestToken !== currentToken) {
        currentToken = latestToken;
        socket.auth = { token: latestToken };
      }
    };

    const unsubscribeTokenChange = subscribeAccessTokenChange((nextToken) => {
      if (!nextToken) {
        currentToken = null;
        socket.disconnect();
        return;
      }

      if (nextToken === currentToken) {
        return;
      }

      currentToken = nextToken;
      socket.auth = { token: nextToken };

      socket.disconnect().connect();
    });

    socket.on('connect', syncNotifications);
    socket.on('notification:created', syncNotifications);
    socket.on('connect_error', handleConnectError);

    return () => {
      unsubscribeTokenChange();
      socket.off('connect', syncNotifications);
      socket.off('notification:created', syncNotifications);
      socket.off('connect_error', handleConnectError);
      socket.disconnect();
    };
  }, [isAuthenticated, user, queryClient]);
}
