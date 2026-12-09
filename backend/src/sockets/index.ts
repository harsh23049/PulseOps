import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { env } from '../config/env';
import { verifyAccessToken } from '../modules/auth/auth.crypto';
import type { NotificationDto } from '../modules/notifications/notifications.types';

let io: Server | null = null;

function getUserRoom(userId: string): string {
  return `user:${userId}`;
}

function getSessionRoom(sessionFamilyId: string): string {
  return `session:${sessionFamilyId}`;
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
      if (payload.sid) {
        socket.data.sessionFamilyId = payload.sid;
      }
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

    // Server authorizes and assigns private rooms; clients cannot subscribe to arbitrary IDs.
    void socket.join(getUserRoom(userId));
    const sessionFamilyId = socket.data.sessionFamilyId as string | undefined;
    if (sessionFamilyId) {
      void socket.join(getSessionRoom(sessionFamilyId));
    }
  });

  return io;
}

export function emitNotificationToUser(userId: string, notification: NotificationDto): void {
  if (!io) {
    return;
  }
  try {
    io.to(getUserRoom(userId)).emit('notification:created', { notification });
  } catch (err) {
    // Best-effort real-time delivery; HTTP APIs remain the source of truth.
    console.error('Failed to emit socket notification', err);
  }
}

export function disconnectSessionSockets(sessionFamilyId: string): void {
  if (!io || !sessionFamilyId) {
    return;
  }
  io.in(getSessionRoom(sessionFamilyId)).disconnectSockets(true);
}

export function disconnectUserSockets(userId: string): void {
  if (!io || !userId) {
    return;
  }
  io.in(getUserRoom(userId)).disconnectSockets(true);
}

export function getSocketServer(): Server {
  if (!io) {
    throw new Error('Socket.IO server has not been initialized');
  }
  return io;
}
