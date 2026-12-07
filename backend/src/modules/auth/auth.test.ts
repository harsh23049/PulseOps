import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { prisma } from '../../infrastructure/database/prisma';
import { generateAccessToken, hashRefreshToken } from './auth.crypto';

const app = createApp();
const TEST_EMAIL_DOMAIN = '@auth-test.pulseops.local';

function uniqueEmail(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}${TEST_EMAIL_DOMAIN}`;
}

function extractCookieValue(setCookieHeader: string[] | string | undefined, name: string): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const prefix = `${name}=`;
  const match = headers.find((header) => header.startsWith(prefix));
  if (!match) {
    throw new Error(`Cookie ${name} not found in Set-Cookie header`);
  }
  return match.slice(prefix.length).split(';')[0] ?? '';
}

function getSetCookieLine(setCookieHeader: string[] | string | undefined, name: string): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  return headers.find((header) => header.startsWith(`${name}=`)) ?? '';
}

describe('Auth Module Integration Tests', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await assertConnectedToTestDatabase(prisma);
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma);
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    await prisma.$disconnect();
  });

  it('registers a new user, hashes password & refresh token, and sets HttpOnly cookie', async () => {
    const email = uniqueEmail('register');
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Alice Developer',
        email: `  ${email.toUpperCase()}  `,
        password: 'StrongPassword123!',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.user.passwordHash).toBeUndefined();

    const cookieLine = getSetCookieLine(res.headers['set-cookie'], env.REFRESH_COOKIE_NAME);
    expect(cookieLine).toContain('HttpOnly');
    expect(cookieLine).toContain('Path=/api/v1/auth');

    const rawRefresh = extractCookieValue(res.headers['set-cookie'], env.REFRESH_COOKIE_NAME);
    const dbSession = await prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(rawRefresh) },
    });
    expect(dbSession).not.toBeNull();
    expect(dbSession?.revokedAt).toBeNull();
  });

  it('rejects duplicate email registration', async () => {
    const email = uniqueEmail('dup');
    await request(app).post('/api/v1/auth/register').send({
      name: 'First User',
      email,
      password: 'StrongPassword123!',
    });

    const dupRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Second User',
      email: email.toUpperCase(),
      password: 'StrongPassword123!',
    });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.success).toBe(false);
    expect(dupRes.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('logs in a registered user and creates a new session family', async () => {
    const email = uniqueEmail('login');
    await request(app).post('/api/v1/auth/register').send({
      name: 'Bob Engineer',
      email,
      password: 'StrongPassword123!',
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'StrongPassword123!',
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.accessToken).toEqual(expect.any(String));
    expect(loginRes.body.data.user.email).toBe(email);

    const sessions = await prisma.userSession.findMany({
      where: { user: { email } },
    });
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.sessionFamilyId).not.toBe(sessions[1]?.sessionFamilyId);
  });

  it('rejects invalid password and nonexistent user with generic error', async () => {
    const email = uniqueEmail('invalid-pw');
    await request(app).post('/api/v1/auth/register').send({
      name: 'Charlie',
      email,
      password: 'StrongPassword123!',
    });

    const wrongPwRes = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'WrongPassword!',
    });
    expect(wrongPwRes.status).toBe(401);
    expect(wrongPwRes.body.error.code).toBe('INVALID_CREDENTIALS');

    const missingUserRes = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: uniqueEmail('nonexistent'),
        password: 'StrongPassword123!',
      });
    expect(missingUserRes.status).toBe(401);
    expect(missingUserRes.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('prevents Google-only users (null passwordHash) from password login', async () => {
    const email = uniqueEmail('google-only');
    await prisma.user.create({
      data: {
        name: 'Google User',
        email,
        passwordHash: null,
        emailVerified: true,
        oauthAccounts: {
          create: {
            provider: 'google',
            providerAccountId: `google-sub-${crypto.randomUUID()}`,
          },
        },
      },
    });

    const res = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'AnyPassword123!',
    });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rotates refresh token atomically, preserves sessionFamilyId, and sets lastUsedAt', async () => {
    const email = uniqueEmail('refresh');
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Dana',
      email,
      password: 'StrongPassword123!',
    });

    const oldRefresh = extractCookieValue(regRes.headers['set-cookie'], env.REFRESH_COOKIE_NAME);
    const oldSession = await prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(oldRefresh) },
    });

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${oldRefresh}`);

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toEqual(expect.any(String));

    const newRefresh = extractCookieValue(
      refreshRes.headers['set-cookie'],
      env.REFRESH_COOKIE_NAME,
    );
    expect(newRefresh).not.toBe(oldRefresh);

    const updatedOldSession = await prisma.userSession.findUnique({
      where: { id: oldSession!.id },
    });
    const newSession = await prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(newRefresh) },
    });

    expect(updatedOldSession?.revokedAt).not.toBeNull();
    expect(updatedOldSession?.rotatedAt).not.toBeNull();
    expect(updatedOldSession?.lastUsedAt).not.toBeNull();
    expect(newSession?.sessionFamilyId).toBe(oldSession?.sessionFamilyId);
    expect(newSession?.revokedAt).toBeNull();
    expect(newSession?.rotatedAt).toBeNull();
  });

  it('rejects expired refresh token', async () => {
    const email = uniqueEmail('expired');
    const user = await prisma.user.create({
      data: {
        name: 'Expired User',
        email,
        passwordHash: null,
      },
    });

    const rawToken = crypto.randomBytes(32).toString('base64url');
    await prisma.userSession.create({
      data: {
        userId: user.id,
        sessionFamilyId: crypto.randomUUID(),
        refreshTokenHash: hashRefreshToken(rawToken),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${rawToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('REFRESH_TOKEN_EXPIRED');
  });

  it('detects rotated token reuse and revokes only that session family', async () => {
    const email = uniqueEmail('reuse');
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Eve',
      email,
      password: 'StrongPassword123!',
    });
    const device1Token1 = extractCookieValue(regRes.headers['set-cookie'], env.REFRESH_COOKIE_NAME);

    // Second independent device login (different session family)
    const login2Res = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'StrongPassword123!',
    });
    const device2Token = extractCookieValue(
      login2Res.headers['set-cookie'],
      env.REFRESH_COOKIE_NAME,
    );

    // Device 1 rotates token1 -> token2
    const rotateRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${device1Token1}`);
    expect(rotateRes.status).toBe(200);
    const device1Token2 = extractCookieValue(
      rotateRes.headers['set-cookie'],
      env.REFRESH_COOKIE_NAME,
    );

    // Replay of already-rotated device1Token1 triggers reuse detection
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${device1Token1}`);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // Device 1's active token2 must now be revoked
    const device1Token2Res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${device1Token2}`);
    expect(device1Token2Res.status).toBe(401);

    // Device 2's unrelated session family must still work
    const device2RefreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${device2Token}`);
    expect(device2RefreshRes.status).toBe(200);
  });

  it('handles concurrent refresh requests atomically so only one succeeds', async () => {
    const email = uniqueEmail('concurrent');
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Frank',
      email,
      password: 'StrongPassword123!',
    });
    const refreshToken = extractCookieValue(regRes.headers['set-cookie'], env.REFRESH_COOKIE_NAME);

    const [resA, resB] = await Promise.all([
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${refreshToken}`),
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${refreshToken}`),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);
  });

  it('logs out a single session, clears cookie, and rejects subsequent refresh as revoked', async () => {
    const email = uniqueEmail('logout');
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Grace',
      email,
      password: 'StrongPassword123!',
    });
    const refreshToken = extractCookieValue(regRes.headers['set-cookie'], env.REFRESH_COOKIE_NAME);

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${refreshToken}`);

    expect(logoutRes.status).toBe(200);
    const clearCookieLine = getSetCookieLine(
      logoutRes.headers['set-cookie'],
      env.REFRESH_COOKIE_NAME,
    );
    expect(clearCookieLine).toContain('Path=/api/v1/auth');
    expect(clearCookieLine).toContain('Expires=Thu, 01 Jan 1970');

    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${refreshToken}`);
    expect(refreshAfterLogout.status).toBe(401);
    expect(refreshAfterLogout.body.error.code).toBe('SESSION_REVOKED');

    const loggedOutSession = await prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
    });
    expect(loggedOutSession?.revokedAt).not.toBeNull();
    expect(loggedOutSession?.rotatedAt).toBeNull();
  });

  it('does not treat an ordinary logged-out session with lastUsedAt as rotated-token reuse', async () => {
    const email = uniqueEmail('logout-lastused');
    const user = await prisma.user.create({
      data: { name: 'LastUsed User', email, passwordHash: null },
    });
    const familyId = crypto.randomUUID();
    const loggedOutRaw = crypto.randomBytes(32).toString('base64url');
    const activeRaw = crypto.randomBytes(32).toString('base64url');

    await prisma.userSession.createMany({
      data: [
        {
          userId: user.id,
          sessionFamilyId: familyId,
          refreshTokenHash: hashRefreshToken(loggedOutRaw),
          lastUsedAt: new Date(Date.now() - 10_000),
          revokedAt: new Date(),
          rotatedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
        },
        {
          userId: user.id,
          sessionFamilyId: familyId,
          refreshTokenHash: hashRefreshToken(activeRaw),
          expiresAt: new Date(Date.now() + 60_000),
        },
      ],
    });

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${loggedOutRaw}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_REVOKED');

    // Sibling session in the same family must NOT be revoked by ordinary logout replay
    const sibling = await prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(activeRaw) },
    });
    expect(sibling?.revokedAt).toBeNull();
  });

  it('logs out all sessions for an authenticated user', async () => {
    const email = uniqueEmail('logout-all');
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Heidi',
      email,
      password: 'StrongPassword123!',
    });
    const token1 = extractCookieValue(regRes.headers['set-cookie'], env.REFRESH_COOKIE_NAME);

    const login2Res = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'StrongPassword123!',
    });
    const accessToken = login2Res.body.data.accessToken as string;
    const token2 = extractCookieValue(login2Res.headers['set-cookie'], env.REFRESH_COOKIE_NAME);

    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(logoutAllRes.status).toBe(200);

    const res1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${token1}`);
    const res2 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${token2}`);

    expect(res1.status).toBe(401);
    expect(res2.status).toBe(401);
  });

  it('protects /me against missing or invalid access tokens and returns safe profile for valid token', async () => {
    const missingRes = await request(app).get('/api/v1/auth/me');
    expect(missingRes.status).toBe(401);

    const invalidRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not-a-valid-jwt');
    expect(invalidRes.status).toBe(401);

    const email = uniqueEmail('me');
    const user = await prisma.user.create({
      data: {
        name: 'Ivan',
        email,
        passwordHash: null,
      },
    });
    const accessToken = generateAccessToken(user.id);

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe(email);
    expect(meRes.body.data.user.passwordHash).toBeUndefined();
  });

  it('rejects cross-origin CSRF attempts on refresh endpoint', async () => {
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://malicious.example.com')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=dummy`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_ORIGIN_MISMATCH');
  });
});
