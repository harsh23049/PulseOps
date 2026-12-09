import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken } from '../../../lib/authRefreshCoordinator';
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
    const token = getAccessToken();
    if (!isAuthenticated || !user || !token) {
      return;
    }

    const socket: Socket = io(resolveSocketOrigin(), {
      auth: { token },
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    const syncNotifications = () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
    };

    socket.on('connect', syncNotifications);
    socket.on('notification:created', syncNotifications);

    return () => {
      socket.off('connect', syncNotifications);
      socket.off('notification:created', syncNotifications);
      socket.disconnect();
    };
  }, [isAuthenticated, user, queryClient]);
}
