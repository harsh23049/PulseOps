import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertConnectedToTestDatabase } from '../../tests/dbGuard';
import { createApp } from '../app';
import { env } from '../config/env';
import { prisma } from '../infrastructure/database/prisma';
import { generateAccessToken } from '../modules/auth/auth.crypto';
import { initializeSockets } from './index';

const SOCKET_TEST_DOMAIN = '@socket-test.pulseops.local';
const ORIGIN = env.CORS_ORIGIN;

const app = createApp();
let httpServer: http.Server;
let baseUrl: string;
let ioServer: ReturnType<typeof initializeSockets>;
const openClients: ClientSocket[] = [];

async function createTestUser(prefix: string) {
  return prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}-${crypto.randomUUID()}${SOCKET_TEST_DOMAIN}`,
      passwordHash: null,
      emailVerified: true,
    },
  });
}

async function sessionToken(userId: string, ttl = 900) {
  const sid = crypto.randomUUID();
  await prisma.userSession.create({
    data: {
      userId,
      sessionFamilyId: sid,
      refreshTokenHash: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  return jwt.sign({ type: 'access', sid }, env.JWT_SECRET, {
    subject: userId,
    expiresIn: ttl,
    algorithm: 'HS256',
  });
}

function connectSocket(token?: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const client = createClient(baseUrl, {
      auth: token !== undefined ? { token } : undefined,
      transports: ['websocket'],
      reconnection: false,
    });
    openClients.push(client);

    client.once('connect', () => resolve(client));
    client.once('connect_error', (err) => {
      client.disconnect();
      reject(err);
    });
  });
}

function waitForEvent<T>(client: ClientSocket, event: string, timeoutMs = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(event, onEvent);
      reject(new Error(`Timed out waiting for socket event "${event}"`));
    }, timeoutMs);

    const onEvent = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };

    client.once(event, onEvent);
  });
}

function waitForDisconnect(client: ClientSocket, timeoutMs = 3000): Promise<string> {
  if (!client.connected) {
    return Promise.resolve('already disconnected');
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off('disconnect', onDisconnect);
      reject(new Error('Timed out waiting for socket disconnect'));
    }, timeoutMs);

    const onDisconnect = (reason: string) => {
      clearTimeout(timer);
      resolve(reason);
    };

    client.once('disconnect', onDisconnect);
  });
}

describe('Socket.IO Authentication, Room Isolation & Session Revocation', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await assertConnectedToTestDatabase(prisma);

    httpServer = http.createServer(app);
    ioServer = initializeSockets(httpServer);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });

    const address = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    while (openClients.length > 0) {
      const client = openClients.pop();
      if (client) {
        client.disconnect();
      }
    }
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma);
    const testUsers = await prisma.user.findMany({
      where: { email: { endsWith: SOCKET_TEST_DOMAIN } },
      select: { id: true },
    });
    const userIds = testUsers.map((u) => u.id);
    if (userIds.length > 0) {
      const memberships = await prisma.workspaceMember.findMany({
        where: { userId: { in: userIds } },
        select: { workspaceId: true },
      });
      const wsIds = [...new Set(memberships.map((m) => m.workspaceId))];
      if (wsIds.length > 0) {
        await prisma.workspace.deleteMany({
          where: { id: { in: wsIds } },
        });
      }
      await prisma.user.deleteMany({
        where: { id: { in: userIds } },
      });
    }

    await new Promise<void>((resolve) => {
      void ioServer.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  it('rejects missing, invalid, and expired JWTs and accepts valid JWTs', async () => {
    const user = await createTestUser('jwt-check');

    await expect(connectSocket(undefined)).rejects.toThrow(/UNAUTHORIZED/);
    await expect(connectSocket('not-a-valid-jwt')).rejects.toThrow(/UNAUTHORIZED/);

    const expiredToken = jwt.sign({ type: 'access' }, env.JWT_SECRET, {
      subject: user.id,
      expiresIn: -10,
      algorithm: 'HS256',
    });
    await expect(connectSocket(expiredToken)).rejects.toThrow(/UNAUTHORIZED/);

    await expect(connectSocket(generateAccessToken(user.id))).rejects.toThrow(/UNAUTHORIZED/);
    const validToken = await sessionToken(user.id);
    const client = await connectSocket(validToken);
    expect(client.connected).toBe(true);
  });

  it('isolates server-controlled user rooms and delivers to multiple connections for the same user', async () => {
    const owner = await createTestUser('owner');
    const userA = await createTestUser('user-a');
    const userB = await createTestUser('user-b');

    const ownerToken = generateAccessToken(owner.id);
    const userAToken = await sessionToken(userA.id);
    const userBToken = await sessionToken(userB.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Socket Isolation Workspace' })
      .expect(201);
    const workspaceId = wsRes.body.data.workspace.id as string;

    const clientA = await connectSocket(userAToken);
    const clientB1 = await connectSocket(userBToken);
    const clientB2 = await connectSocket(userBToken);

    // Client A attempts to spoof joining User B's room; server must ignore arbitrary joins.
    clientA.emit('join', `user:${userB.id}`);

    let userAReceived = false;
    clientA.on('notification:created', () => {
      userAReceived = true;
    });

    const eventPromiseB1 = waitForEvent<{ notification: { id: string; userId: string } }>(
      clientB1,
      'notification:created',
    );
    const eventPromiseB2 = waitForEvent<{ notification: { id: string; userId: string } }>(
      clientB2,
      'notification:created',
    );

    const inviteRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: userB.email, role: 'MEMBER' })
      .expect(201);

    const [payloadB1, payloadB2] = await Promise.all([eventPromiseB1, eventPromiseB2]);

    expect(payloadB1.notification.userId).toBe(userB.id);
    expect(payloadB2.notification.id).toBe(payloadB1.notification.id);

    // Confirm the notification was already persisted in PostgreSQL before delivery.
    const persisted = await prisma.notification.findUnique({
      where: { id: payloadB1.notification.id },
    });
    expect(persisted).not.toBeNull();
    expect(persisted?.userId).toBe(userB.id);
    expect(inviteRes.body.data.invitation.id).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(userAReceived).toBe(false);
  });

  it('does not fail invitation creation when socket emission throws', async () => {
    const owner = await createTestUser('resilient-owner');
    const invitee = await createTestUser('resilient-invitee');
    const ownerToken = generateAccessToken(owner.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Socket Resilience Workspace' })
      .expect(201);
    const workspaceId = wsRes.body.data.workspace.id as string;

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(ioServer, 'to').mockImplementationOnce(() => {
      throw new Error('Simulated socket transport error');
    });

    const inviteRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: invitee.email, role: 'MEMBER' })
      .expect(201);

    expect(inviteRes.body.data.invitation.email).toBe(invitee.email);
    expect(consoleSpy).toHaveBeenCalled();

    const persisted = await prisma.notification.findFirst({
      where: { userId: invitee.id },
    });
    expect(persisted).not.toBeNull();
  });

  it('revalidates sockets even if the invalidation message is lost', async () => {
    const user = await createTestUser('missed');
    const socket = await connectSocket(await sessionToken(user.id));
    await prisma.userSession.updateMany({
      where: { userId: user.id },
      data: { revokedAt: new Date() },
    });
    await waitForDisconnect(socket, 8000);
    expect(socket.connected).toBe(false);
  });
  it('expires a connected socket and rejects its stale token', async () => {
    const user = await createTestUser('expiry');
    const token = await sessionToken(user.id, 2);
    const client = await connectSocket(token);
    await waitForDisconnect(client);
    await expect(connectSocket(token)).rejects.toThrow(/UNAUTHORIZED/);
  });

  it('reconnects after rotation and invalidates the family on replay', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Refresh Socket',
        email: crypto.randomUUID() + SOCKET_TEST_DOMAIN,
        password: 'StrongPassword123!',
      })
      .expect(201);
    const cookies = reg.headers['set-cookie'] as unknown as string[];
    const refresh = () =>
      request(app).post('/api/v1/auth/refresh').set('Origin', ORIGIN).set('Cookie', cookies);
    const rotated = await refresh().expect(200);
    const token = rotated.body.data.accessToken;
    const client = await connectSocket(token);
    const done = waitForDisconnect(client);
    await refresh().expect(401);
    await done;
    await expect(connectSocket(token)).rejects.toThrow(/UNAUTHORIZED/);
  });

  it('disconnects only the logged-out session socket on logout and all user sockets on logout-all', async () => {
    const email = `session-socket-${crypto.randomUUID()}${SOCKET_TEST_DOMAIN}`;
    const otherEmail = `other-socket-${crypto.randomUUID()}${SOCKET_TEST_DOMAIN}`;
    const password = 'StrongPassword123!';

    const regRes1 = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Session User', email, password })
      .expect(201);
    const session1Token = regRes1.body.data.accessToken as string;
    const session1Cookies = regRes1.headers['set-cookie'] as unknown as string[];

    const loginRes2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const session2Token = loginRes2.body.data.accessToken as string;

    const otherReg = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Other User', email: otherEmail, password })
      .expect(201);
    const otherToken = otherReg.body.data.accessToken as string;

    const socketSession1 = await connectSocket(session1Token);
    const socketSession2 = await connectSocket(session2Token);
    const socketOther = await connectSocket(otherToken);

    const session1DisconnectPromise = waitForDisconnect(socketSession1);

    await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', ORIGIN)
      .set('Cookie', session1Cookies)
      .expect(200);

    await session1DisconnectPromise;
    await expect(connectSocket(session1Token)).rejects.toThrow(/UNAUTHORIZED/);
    expect(socketSession1.connected).toBe(false);
    expect(socketSession2.connected).toBe(true);
    expect(socketOther.connected).toBe(true);

    const session2DisconnectPromise = waitForDisconnect(socketSession2);

    await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${session2Token}`)
      .set('Origin', ORIGIN)
      .expect(200);

    await session2DisconnectPromise;
    await expect(connectSocket(session2Token)).rejects.toThrow(/UNAUTHORIZED/);
    expect(socketSession2.connected).toBe(false);
    expect(socketOther.connected).toBe(true);
  });
});
