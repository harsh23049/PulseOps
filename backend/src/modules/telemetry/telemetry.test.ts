import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { createApp } from '../../app';
import { env } from '../../config/env';
import { prisma } from '../../infrastructure/database/prisma';
import { generateAccessToken } from '../auth/auth.crypto';

const app = createApp();
const TELEMETRY_TEST_DOMAIN = '@telemetry-test.pulseops.local';

async function createUser(prefix: string) {
  return prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}-${crypto.randomUUID()}${TELEMETRY_TEST_DOMAIN}`,
      passwordHash: null,
      emailVerified: true,
    },
  });
}

function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    eventId: crypto.randomUUID(),
    schemaVersion: 1,
    timestamp: new Date().toISOString(),
    method: 'GET',
    route: '/api/users/:id',
    statusCode: 200,
    durationMs: 25.5,
    service: 'orders-api',
    environment: 'PRODUCTION',
    ...overrides,
  };
}

describe('Telemetry Ingestion API (POST /api/v1/telemetry/ingest)', () => {
  const createdWorkspaceIds: string[] = [];

  beforeAll(async () => {
    await prisma.$connect();
    await assertConnectedToTestDatabase(prisma);
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma);
    if (createdWorkspaceIds.length > 0) {
      await prisma.telemetryEvent.deleteMany({
        where: { workspaceId: { in: createdWorkspaceIds } },
      });
      await prisma.projectEnvironment.deleteMany({
        where: { project: { workspaceId: { in: createdWorkspaceIds } } },
      });
      await prisma.project.deleteMany({
        where: { workspaceId: { in: createdWorkspaceIds } },
      });
      await prisma.workspace.deleteMany({
        where: { id: { in: createdWorkspaceIds } },
      });
    }
    await prisma.user.deleteMany({
      where: { email: { endsWith: TELEMETRY_TEST_DOMAIN } },
    });
    await prisma.$disconnect();
  });

  async function setupProjectAndKey(prefix: string) {
    const owner = await createUser(prefix);
    const ownerToken = generateAccessToken(owner.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `${prefix} Workspace` })
      .expect(201);
    const workspaceId = wsRes.body.data.workspace.id as string;
    createdWorkspaceIds.push(workspaceId);

    const projRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `${prefix} Service` })
      .expect(201);
    const projectId = projRes.body.data.project.id as string;
    const prodEnv = (projRes.body.data.project.environments as Array<{ id: string; type: string }>).find(
      (e) => e.type === 'PRODUCTION',
    )!;

    const keyRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${prodEnv.id}/api-keys`,
      )
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Ingest Key' })
      .expect(201);

    return {
      owner,
      ownerToken,
      workspaceId,
      projectId,
      environmentId: prodEnv.id,
      rawKey: keyRes.body.data.rawKey as string,
      keyId: keyRes.body.data.apiKey.id as string,
    };
  }

  it('accepts valid telemetry, deduplicates eventIds, and ignores client-supplied tenant IDs', async () => {
    const tenantA = await setupProjectAndKey('tenant-a');
    const tenantB = await setupProjectAndKey('tenant-b');

    const duplicateEventId = crypto.randomUUID();
    const res1 = await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', `Bearer ${tenantA.rawKey}`)
      .send({
        events: [
          makeEvent({
            eventId: duplicateEventId,
            // Attempt to spoof tenant B IDs:
            workspaceId: tenantB.workspaceId,
            projectId: tenantB.projectId,
            environmentId: tenantB.environmentId,
          }),
          makeEvent({ eventId: duplicateEventId }),
          makeEvent({ statusCode: 500, route: '/api/orders' }),
        ],
      })
      .expect(202);

    expect(res1.body.data).toEqual({
      accepted: 3,
      inserted: 2,
      deduplicated: 1,
    });

    const res2 = await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', `Bearer ${tenantA.rawKey}`)
      .send({
        events: [makeEvent({ eventId: duplicateEventId })],
      })
      .expect(202);

    expect(res2.body.data).toEqual({
      accepted: 1,
      inserted: 0,
      deduplicated: 1,
    });

    const tenantAEvents = await prisma.telemetryEvent.findMany({
      where: { environmentId: tenantA.environmentId },
    });
    const tenantBEvents = await prisma.telemetryEvent.findMany({
      where: { environmentId: tenantB.environmentId },
    });

    expect(tenantAEvents).toHaveLength(2);
    expect(tenantBEvents).toHaveLength(0);
  });

  it('rejects JWTs, invalid/revoked/expired keys, and archived tenants', async () => {
    const tenant = await setupProjectAndKey('auth-reject');

    // User JWT must never be accepted for telemetry ingestion.
    await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', `Bearer ${tenant.ownerToken}`)
      .send({ events: [makeEvent()] })
      .expect(401);

    await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', 'Bearer po_live_invalid_key_00000')
      .send({ events: [makeEvent()] })
      .expect(401);

    // Expired key
    await prisma.projectApiKey.update({
      where: { id: tenant.keyId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', `Bearer ${tenant.rawKey}`)
      .send({ events: [makeEvent()] })
      .expect(401);

    // Restore expiry, then revoke
    await prisma.projectApiKey.update({
      where: { id: tenant.keyId },
      data: { expiresAt: null, revokedAt: new Date() },
    });
    await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', `Bearer ${tenant.rawKey}`)
      .send({ events: [makeEvent()] })
      .expect(401);

    // Create fresh key, then archive project
    const freshKeyRes = await request(app)
      .post(
        `/api/v1/workspaces/${tenant.workspaceId}/projects/${tenant.projectId}/environments/${tenant.environmentId}/api-keys`,
      )
      .set('Authorization', `Bearer ${tenant.ownerToken}`)
      .send({ name: 'Fresh Key' })
      .expect(201);
    const freshKey = freshKeyRes.body.data.rawKey as string;

    await request(app)
      .post(`/api/v1/workspaces/${tenant.workspaceId}/projects/${tenant.projectId}/archive`)
      .set('Authorization', `Bearer ${tenant.ownerToken}`)
      .expect(200);

    await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', `Bearer ${freshKey}`)
      .send({ events: [makeEvent()] })
      .expect(403);
  });

  it('rejects malformed payloads and oversized batches with all-or-nothing semantics', async () => {
    const tenant = await setupProjectAndKey('validation');

    // Query string in route + valid event -> whole batch rejected
    await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', `Bearer ${tenant.rawKey}`)
      .send({
        events: [
          makeEvent(),
          makeEvent({ route: '/api/users?secret=123' }),
        ],
      })
      .expect(400);

    // >100 events rejected
    const tooMany = Array.from({ length: 101 }, () => makeEvent());
    await request(app)
      .post('/api/v1/telemetry/ingest')
      .set('Authorization', `Bearer ${tenant.rawKey}`)
      .send({ events: tooMany })
      .expect(400);

    // Confirm nothing from the rejected batches was persisted
    const count = await prisma.telemetryEvent.count({
      where: { environmentId: tenant.environmentId },
    });
    expect(count).toBe(0);
  });

  it('enforces rate limiting on /api/v1/telemetry/ingest', async () => {
    const tenant = await setupProjectAndKey('rate-limit');
    let hitRateLimit = false;

    for (let i = 0; i <= env.TELEMETRY_INGEST_RATE_LIMIT; i += 1) {
      const res = await request(app)
        .post('/api/v1/telemetry/ingest')
        .set('Authorization', `Bearer ${tenant.rawKey}`)
        .set('X-Forwarded-For', '203.0.113.55')
        .send({ events: [makeEvent()] });

      if (res.status === 429) {
        expect(res.headers['retry-after']).toBeDefined();
        expect(res.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
        hitRateLimit = true;
        break;
      }
    }

    expect(hitRateLimit).toBe(true);
  });
});
