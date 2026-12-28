import { randomUUID } from 'node:crypto';
import { createAdapter } from '@socket.io/redis-adapter';
import { connection, coordination, prefix } from '../infrastructure/redis/client';
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { prisma } from '../infrastructure/database/prisma';
import { env } from '../config/env';
import { verifyAccessToken } from '../modules/auth/auth.crypto';
import type { NotificationDto } from '../modules/notifications/notifications.types';

const channel = prefix + ':inbox';
const sender = randomUUID();
export function hasSockets() {
  return !!io;
}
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

  const server = io;
  const pub = connection(),
    sub = connection(true);
  void pub.connect().catch(() => console.warn({ event: 'socket.publisher_unavailable' }));
  let closed = false;
  // The adapter fires commands without awaiting them, including during shutdown.
  for (const client of [pub, sub]) {
    const send = client.sendCommand.bind(client);
    client.sendCommand = (command, stream) => {
      const result = send(command, stream);
      void Promise.resolve(result).catch(() => {
        if (!closed) console.warn({ event: 'socket.redis_error' });
      });
      return result;
    };
  }
  server.adapter(createAdapter(pub, sub, { key: prefix + ':socket' }));
  sub.on('message', (topic, message) => {
    if (topic !== channel) return;
    const [source, id] = message.split('|');
    if (source !== sender && id) void localDelivery(server, id);
  });
  void sub.subscribe(channel).catch(() => console.warn({ event: 'socket.subscribe_failed' }));
  const timer = setInterval(() => void revalidate(server), 5000);
  httpServer.once('close', () => {
    closed = true;
    clearInterval(timer);
    if (io === server) io = null;
    pub.disconnect();
    sub.disconnect();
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

async function revalidate(server: Server) {
  const sockets = [...server.sockets.sockets.values()];
  if (!sockets.length) return;
  try {
    const sessions = await prisma.userSession.findMany({
      where: {
        sessionFamilyId: { in: sockets.map((s) => s.data.sessionFamilyId) },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { sessionFamilyId: true, userId: true },
    });
    const valid = new Set(sessions.map((s) => s.userId + ':' + s.sessionFamilyId));
    for (const s of sockets)
      if (!valid.has(s.data.userId + ':' + s.data.sessionFamilyId)) s.disconnect(true);
  } catch {
    console.warn({ event: 'socket.revalidation_failed' });
  }
}
async function localDelivery(server: Server, id: string) {
  try {
    const row = await prisma.notification.findFirst({
      where: {
        id,
        OR: [
          { type: { not: 'INCIDENT' } },
          { recipientMember: { workspace: { archivedAt: null } } },
        ],
      },
      omit: { dispatchPending: true },
      include: {
        user: {
          select: {
            sessions: {
              where: { revokedAt: null, expiresAt: { gt: new Date() } },
              select: { sessionFamilyId: true, expiresAt: true },
            },
          },
        },
      },
    });
    if (!row) return;
    const { user, ...notification } = row;
    const active = new Set(
      user.sessions.filter((s) => +s.expiresAt > Date.now()).map((s) => s.sessionFamilyId),
    );
    const room = getUserRoom(row.userId);
    for (const key of server.sockets.adapter.rooms.get(room) ?? []) {
      const socket = server.sockets.sockets.get(key);
      if (
        socket &&
        (socket.data.expiresAt <= Date.now() || !active.has(socket.data.sessionFamilyId))
      )
        socket.disconnect(true);
    }
    server.to(room).local.emit('notification:created', { notification });
  } catch {
    console.error({ event: 'socket.delivery_failed' });
  }
}
export async function emitNotificationToUser(_userId: string, notification: NotificationDto) {
  if (io) await localDelivery(io, notification.id);
  try {
    return (await coordination((r) => r.publish(channel, sender + '|' + notification.id))) > 0;
  } catch {
    return false;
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
