import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { env } from '../config/env';
import { verifyAccessToken } from '../modules/auth/auth.crypto';
import type { NotificationDto } from '../modules/notifications/notifications.types';

let io: Server | null = null;

function getUserRoom(userId: string): string {
  return `user:${userId}`;
}

export function initializeSockets(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN,
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const authToken = socket.handshake.auth?.token;
    const headerAuth = socket.handshake.headers.authorization;
    const rawToken =
      typeof authToken === 'string' && authToken.length > 0
        ? authToken
        : typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')
          ? headerAuth.slice('Bearer '.length).trim()
          : null;

    if (!rawToken) {
      next(new Error('UNAUTHORIZED'));
      return;
    }

    try {
      const payload = verifyAccessToken(rawToken);
      socket.data.userId = payload.sub;
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId as string | undefined;
    if (!userId) {
      socket.disconnect(true);
      return;
    }

    // Server authorizes and assigns the user's private room; clients cannot subscribe to arbitrary IDs.
    void socket.join(getUserRoom(userId));
  });

  return io;
}

export function emitNotificationToUser(userId: string, notification: NotificationDto): void {
  if (!io) {
    return;
  }
  io.to(getUserRoom(userId)).emit('notification:created', { notification });
}

export function getSocketServer(): Server {
  if (!io) {
    throw new Error('Socket.IO server has not been initialized');
  }
  return io;
}
