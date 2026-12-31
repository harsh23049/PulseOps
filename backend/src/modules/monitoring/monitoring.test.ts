import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { monitoringRepository } from './monitoring.repository';
import { createApp } from '../../app';
import { prisma } from '../../infrastructure/database/prisma';
import { generateAccessToken } from '../auth/auth.crypto';

const app = createApp();
const MON_TEST_DOMAIN = '@monitoring-test.pulseops.local';

async function createUser(prefix: string) {
  return prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}-${crypto.randomUUID()}${MON_TEST_DOMAIN}`,
      passwordHash: null,
      emailVerified: true,
    },
  });
}

describe('Monitoring Aggregation API', () => {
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
      where: { email: { endsWith: MON_TEST_DOMAIN } },
    });
    await prisma.$disconnect();
  });

  it('returns empty metrics cleanly, computes accurate percentiles, and enforces tenant isolation', async () => {
    const owner = await createUser('owner');
    const outsider = await createUser('outsider');
    const ownerToken = generateAccessToken(owner.id);
    const outsiderToken = generateAccessToken(outsider.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Monitoring Workspace' })
      .expect(201);
    const workspaceId = wsRes.body.data.workspace.id as string;
    createdWorkspaceIds.push(workspaceId);

    const projRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Payments API' })
      .expect(201);
    const projectId = projRes.body.data.project.id as string;
    const envs = projRes.body.data.project.environments as Array<{ id: string; type: string }>;
    const prodEnv = envs.find((e) => e.type === 'PRODUCTION')!;
    const devEnv = envs.find((e) => e.type === 'DEVELOPMENT')!;

    // 1. Empty dataset returns zeroes and null latencies
    const emptyRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/monitoring/overview`)
      .query({ environmentId: prodEnv.id, range: '24h' })
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(emptyRes.body.data.summary).toEqual({
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      errorRate: 0,
      avgLatencyMs: null,
      p50LatencyMs: null,
      p95LatencyMs: null,
      p99LatencyMs: null,
    });
    expect(emptyRes.body.data.timeSeries).toEqual([]);

    // 2. Outsider cannot access monitoring data
    await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/monitoring/overview`)
      .query({ environmentId: prodEnv.id, range: '24h' })
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(403);

    const other = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Other' })
      .expect(201);
    for (const view of ['overview', 'endpoints', 'errors']) {
      await request(app)
        .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/monitoring/${view}`)
        .query({ environmentId: other.body.data.project.environments[0].id })
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(404);
    }
    // 3. Seed deterministic telemetry in PRODUCTION and verify DEVELOPMENT stays isolated
    const now = Date.now();
    const durations = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    await prisma.telemetryEvent.createMany({
      data: durations.map((durationMs, idx) => ({
        eventId: `evt-${idx}-${crypto.randomUUID()}`,
        workspaceId,
        projectId,
        environmentId: prodEnv.id,
        method: idx < 8 ? 'GET' : 'POST',
        route: idx < 8 ? '/api/payments' : '/api/orders',
        statusCode: idx === 9 ? 500 : 200,
        durationMs,
        timestamp: new Date(now - idx * 60_000),
        service: 'payments-api',
        errorName: idx === 9 ? 'DatabaseError' : null,
        errorCode: idx === 9 ? 'ECONNRESET' : null,
        errorMessage: idx === 9 ? 'Connection reset by peer' : null,
        schemaVersion: 1,
      })),
    });

    // Out-of-window failures must affect neither counts, percentiles, routes nor errors.
    await prisma.telemetryEvent.createMany({
      data: [now + 240000, now - 86400001].map((timestamp) => ({
        eventId: crypto.randomUUID(),
        workspaceId,
        projectId,
        environmentId: prodEnv.id,
        method: 'GET',
        route: '/outside',
        statusCode: 500,
        durationMs: 99999,
        timestamp: new Date(timestamp),
      })),
    });
    const boundary = await monitoringRepository.getOverviewSummary(
      prodEnv.id,
      new Date(now - 60000),
      new Date(now),
    );
    expect(boundary.totalRequests).toBe(2);
    expect(boundary.p50LatencyMs).toBe(15);
    const overviewRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/monitoring/overview`)
      .query({ environmentId: prodEnv.id, range: '24h' })
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const summary = overviewRes.body.data.summary;
    expect(
      overviewRes.body.data.timeSeries.reduce(
        (n: number, b: { totalRequests: number }) => n + b.totalRequests,
        0,
      ),
    ).toBe(10);
    expect(summary.totalRequests).toBe(10);
    expect(summary.successfulRequests).toBe(9);
    expect(summary.failedRequests).toBe(1);
    expect(summary.errorRate).toBe(10);
    expect(summary.avgLatencyMs).toBe(55);
    expect(summary.p50LatencyMs).toBe(55);
    expect(summary.p95LatencyMs).toBeGreaterThanOrEqual(90);
    expect(summary.p99LatencyMs).toBeGreaterThanOrEqual(95);
    expect(overviewRes.body.data.timeSeries.length).toBeGreaterThan(0);

    // DEVELOPMENT environment must still be empty
    const devRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/monitoring/overview`)
      .query({ environmentId: devEnv.id, range: '24h' })
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(devRes.body.data.summary.totalRequests).toBe(0);

    // Endpoint breakdown
    const endpointsRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/monitoring/endpoints`)
      .query({ environmentId: prodEnv.id, range: '24h', page: 1, limit: 10 })
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(endpointsRes.body.data.total).toBe(2);
    expect(endpointsRes.body.data.items[0].route).toBe('/api/payments');
    expect(endpointsRes.body.data.items[0].totalRequests).toBe(8);
    expect(endpointsRes.body.data.items[1].route).toBe('/api/orders');
    expect(endpointsRes.body.data.items[1].errorRate).toBe(50);

    // Recent errors
    const errorsRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/monitoring/errors`)
      .query({ environmentId: prodEnv.id, range: '24h', page: 1, limit: 10 })
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(errorsRes.body.data.total).toBe(1);
    expect(errorsRes.body.data.items[0].statusCode).toBe(500);
    expect(errorsRes.body.data.items[0].errorCode).toBe('ECONNRESET');
    await prisma.telemetryEvent.create({
      data: {
        eventId: crypto.randomUUID(),
        workspaceId,
        projectId: other.body.data.project.id,
        environmentId: other.body.data.project.environments[0].id,
        method: 'GET',
        route: '/slow',
        statusCode: 500,
        durationMs: 1000,
        timestamp: new Date(now),
      },
    });
    const url = '/api/v1/workspaces/' + workspaceId + '/overview';
    const result = await request(app)
      .get(url)
      .set('Authorization', 'Bearer ' + ownerToken)
      .expect(200);
    expect(result.body.data).toMatchObject({ requests: 11, errors: 2 });
    expect(result.body.data.p95).toBeCloseTo(550, 9);
    expect(result.body.data.average).toBeCloseTo(1550 / 11);
    await request(app)
      .get(url)
      .set('Authorization', 'Bearer ' + outsiderToken)
      .expect(403);
    await request(app)
      .get(url)
      .query({ projectId, environmentId: other.body.data.project.environments[0].id })
      .set('Authorization', 'Bearer ' + ownerToken)
      .expect(404);
  });
});
