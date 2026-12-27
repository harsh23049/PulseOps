import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { prisma } from '../infrastructure/database/prisma';
import { env } from '../config/env';
import { verifyAccessToken } from '../modules/auth/auth.crypto';
import type { NotificationDto } from '../modules/notifications/notifications.types';

// Close the race between a pending database read and a local logout.
const pending = new Set<{ userId: string; sid: string; revoked: boolean }>();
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

  io.use(async (socket, next) => {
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
      if (!payload.sid || !payload.exp) throw new Error();
      const check = { userId: payload.sub, sid: payload.sid, revoked: false };
      pending.add(check);
      try {
        const session = await prisma.userSession.findFirst({
          where: {
            userId: payload.sub,
            sessionFamilyId: payload.sid,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { expiresAt: true },
        });
        if (!session || check.revoked) throw new Error();
        const expiresAt = Math.min(session.expiresAt.getTime(), payload.exp * 1000);
        if (expiresAt <= Date.now()) throw new Error();
        Object.assign(socket.data, {
          userId: payload.sub,
          sessionFamilyId: payload.sid,
          expiresAt,
        });
        next();
      } finally {
        pending.delete(check);
      }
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

    const remaining = socket.data.expiresAt - Date.now();
    if (remaining <= 0) {
      socket.disconnect(true);
      return;
    }
    const timer = setTimeout(() => socket.disconnect(true), Math.min(2147483647, remaining));
    socket.once('disconnect', () => clearTimeout(timer));
    // Server authorizes and assigns private rooms; clients cannot subscribe to arbitrary IDs.
    void socket.join(getUserRoom(userId));
    const sessionFamilyId = socket.data.sessionFamilyId as string | undefined;
    if (sessionFamilyId) {
      void socket.join(getSessionRoom(sessionFamilyId));
    }
  });

  return io;
}

export function emitNotificationToUser(
  userId: string,
  notification: NotificationDto,
  activeFamilies?: ReadonlySet<string>,
): void {
  if (!io) {
    return;
  }
  try {
    const room = getUserRoom(userId);
    // A delayed event loop may dispatch before the expiration timer runs.
    for (const id of io.sockets.adapter.rooms.get(room) ?? []) {
      const socket = io.sockets.sockets.get(id);
      if (
        socket &&
        (socket.data.expiresAt <= Date.now() ||
          (activeFamilies && !activeFamilies.has(socket.data.sessionFamilyId)))
      )
        socket.disconnect(true);
    }
    io.to(room).emit('notification:created', { notification });
  } catch (err) {
    // Best-effort real-time delivery; HTTP APIs remain the source of truth.
    console.error('Failed to emit socket notification', err);
  }
}

export function disconnectSessionSockets(sessionFamilyId: string): void {
  if (!io || !sessionFamilyId) {
    return;
  }
  for (const check of pending) if (check.sid === sessionFamilyId) check.revoked = true;
  io.in(getSessionRoom(sessionFamilyId)).disconnectSockets(true);
}

export function disconnectUserSockets(userId: string): void {
  if (!io || !userId) {
    return;
  }
  for (const check of pending) if (check.userId === userId) check.revoked = true;
  io.in(getUserRoom(userId)).disconnectSockets(true);
}

export function getSocketServer(): Server {
  if (!io) {
    throw new Error('Socket.IO server has not been initialized');
  }
  return io;
}
