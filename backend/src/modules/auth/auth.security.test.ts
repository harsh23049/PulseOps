import crypto from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import {
  EXPECTED_TEST_DB_NAME,
  assertConnectedToTestDatabase,
  assertSafeTestDatabaseUrl,
} from '../../../tests/dbGuard';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { prisma } from '../../infrastructure/database/prisma';
import { createCsrfOriginMiddleware } from '../../middleware/csrfOrigin';
import { errorHandler } from '../../middleware/errorHandler';
import { hashRefreshToken } from './auth.crypto';

const app = createApp();
const SECURITY_TEST_EMAIL_DOMAIN = '@sec-test.pulseops.local';

describe('Test Database Isolation, Backfill, CSRF & Auth Rate Limiting', () => {
  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma);
    await prisma.user.deleteMany({
      where: { email: { endsWith: SECURITY_TEST_EMAIL_DOMAIN } },
    });
    await prisma.$disconnect();
  });

  it('connects integration tests strictly to pulseops_test and not development DB', async () => {
    expect(env.NODE_ENV).toBe('test');
    const activeDb = await assertConnectedToTestDatabase(prisma);
    expect(activeDb).toBe(EXPECTED_TEST_DB_NAME);
  });

  it('enforces database safety guard against development or production URLs', () => {
    expect(() =>
      assertSafeTestDatabaseUrl(
        'postgresql://pulseops:pulseops_dev_password@localhost:5432/pulseops?schema=public',
      ),
    ).toThrow(/Refusing to run tests against database "pulseops"/);

    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://user:pass@prod-db.example.com:5432/pulseops_prod'),
    ).toThrow(/Refusing to run tests against database "pulseops_prod"/);

    expect(() => assertSafeTestDatabaseUrl(undefined)).toThrow(/not defined/);
    expect(() => assertSafeTestDatabaseUrl('not-a-url')).toThrow(/not a valid URL/);

    expect(() =>
      assertSafeTestDatabaseUrl(
        'postgresql://pulseops:pulseops_dev_password@localhost:5432/pulseops_test?schema=public',
      ),
    ).not.toThrow();
  });

  it('backfills rotated_at only for previously rotated sessions and not ordinary logouts', async () => {
    await assertConnectedToTestDatabase(prisma);

    const user = await prisma.user.create({
      data: {
        name: 'Backfill Test',
        email: `backfill-${crypto.randomUUID()}${SECURITY_TEST_EMAIL_DOMAIN}`,
        passwordHash: null,
      },
    });

    const familyId = crypto.randomUUID();
    const rotatedTime = new Date(Date.now() - 60_000);
    const rotatedHash = hashRefreshToken(crypto.randomBytes(32).toString('base64url'));
    const logoutHash = hashRefreshToken(crypto.randomBytes(32).toString('base64url'));

    await prisma.userSession.createMany({
      data: [
        {
          userId: user.id,
          sessionFamilyId: familyId,
          refreshTokenHash: rotatedHash,
          revokedAt: rotatedTime,
          lastUsedAt: rotatedTime,
          rotatedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
        },
        {
          userId: user.id,
          sessionFamilyId: familyId,
          refreshTokenHash: logoutHash,
          revokedAt: rotatedTime,
          lastUsedAt: null,
          rotatedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
        },
      ],
    });

    await prisma.$executeRaw`
      UPDATE "user_sessions"
      SET "rotated_at" = "last_used_at"
      WHERE "user_id" = ${user.id}::uuid
        AND "revoked_at" IS NOT NULL
        AND "last_used_at" IS NOT NULL
    `;

    const rotatedSession = await prisma.userSession.findUnique({
      where: { refreshTokenHash: rotatedHash },
    });
    const logoutSession = await prisma.userSession.findUnique({
      where: { refreshTokenHash: logoutHash },
    });

    expect(rotatedSession?.rotatedAt).not.toBeNull();
    expect(logoutSession?.rotatedAt).toBeNull();
  });

  it('enforces strict CSRF Origin/Referer validation in production and SameSite=None', async () => {
    const prodApp = express();
    prodApp.post(
      '/cookie-endpoint',
      createCsrfOriginMiddleware({
        allowedOrigin: 'https://app.pulseops.dev',
        nodeEnv: 'production',
        sameSite: 'lax',
      }),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    prodApp.use(errorHandler);

    // Missing Origin and Referer (even with X-Requested-With) -> 403
    const missingBoth = await request(prodApp)
      .post('/cookie-endpoint')
      .set('X-Requested-With', 'XMLHttpRequest');
    expect(missingBoth.status).toBe(403);
    expect(missingBoth.body.error.code).toBe('CSRF_ORIGIN_REQUIRED');

    // Matching Origin -> 200
    const matchingOrigin = await request(prodApp)
      .post('/cookie-endpoint')
      .set('Origin', 'https://app.pulseops.dev');
    expect(matchingOrigin.status).toBe(200);

    // Matching Referer (when Origin absent) -> 200
    const matchingReferer = await request(prodApp)
      .post('/cookie-endpoint')
      .set('Referer', 'https://app.pulseops.dev/dashboard');
    expect(matchingReferer.status).toBe(200);

    // Mismatched Origin -> 403
    const mismatchedOrigin = await request(prodApp)
      .post('/cookie-endpoint')
      .set('Origin', 'https://evil.example.com');
    expect(mismatchedOrigin.status).toBe(403);
    expect(mismatchedOrigin.body.error.code).toBe('CSRF_ORIGIN_MISMATCH');

    // Mismatched Referer -> 403
    const mismatchedReferer = await request(prodApp)
      .post('/cookie-endpoint')
      .set('Referer', 'https://evil.example.com/phish');
    expect(mismatchedReferer.status).toBe(403);
    expect(mismatchedReferer.body.error.code).toBe('CSRF_ORIGIN_MISMATCH');

    // SameSite=None in non-production also rejects missing Origin/Referer
    const sameSiteNoneApp = express();
    sameSiteNoneApp.post(
      '/cookie-endpoint',
      createCsrfOriginMiddleware({
        allowedOrigin: 'https://app.pulseops.dev',
        nodeEnv: 'development',
        sameSite: 'none',
      }),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    sameSiteNoneApp.use(errorHandler);

    const sameSiteNoneMissing = await request(sameSiteNoneApp)
      .post('/cookie-endpoint')
      .set('X-Requested-With', 'XMLHttpRequest');
    expect(sameSiteNoneMissing.status).toBe(403);
    expect(sameSiteNoneMissing.body.error.code).toBe('CSRF_ORIGIN_REQUIRED');
  });

  it('rejects mismatched Origin on POST /api/v1/auth/logout', async () => {
    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil.example.com');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_ORIGIN_MISMATCH');
  });

  it('does not blindly trust proxy headers by default', () => {
    expect(app.get('trust proxy')).toBe(false);
  });

  it('rate-limits POST /api/v1/auth/login after configured limit and sets Retry-After', async () => {
    for (let i = 0; i < env.AUTH_LOGIN_RATE_LIMIT; i += 1) {
      const res = await request(app).post('/api/v1/auth/login').send({});
      expect(res.status).toBe(400);
    }

    const blocked = await request(app).post('/api/v1/auth/login').send({});
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many login attempts. Please try again later.',
      },
    });
  });

  it('rate-limits POST /api/v1/auth/register after configured limit and sets Retry-After', async () => {
    for (let i = 0; i < env.AUTH_REGISTER_RATE_LIMIT; i += 1) {
      const res = await request(app).post('/api/v1/auth/register').send({});
      expect(res.status).toBe(400);
    }

    const blocked = await request(app).post('/api/v1/auth/register').send({});
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many registration attempts. Please try again later.',
      },
    });
  });

  it('rate-limits POST /api/v1/auth/refresh after configured limit and sets Retry-After', async () => {
    for (let i = 0; i < env.AUTH_REFRESH_RATE_LIMIT; i += 1) {
      const res = await request(app).post('/api/v1/auth/refresh');
      expect(res.status).toBe(401);
    }

    const blocked = await request(app).post('/api/v1/auth/refresh');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many token refresh attempts. Please try again later.',
      },
    });
  });

  it('does not rate-limit unrelated endpoints like /api/v1/health', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});
