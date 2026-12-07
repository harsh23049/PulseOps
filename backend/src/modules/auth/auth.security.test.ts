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

const app = createApp();

describe('Test Database Isolation & Auth Rate Limiting', () => {
  afterAll(async () => {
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
