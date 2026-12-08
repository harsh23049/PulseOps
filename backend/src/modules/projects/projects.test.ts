import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { createApp } from '../../app';
import { prisma } from '../../infrastructure/database/prisma';
import { apiKeysService } from '../api-keys/api-keys.service';
import { generateAccessToken } from '../auth/auth.crypto';

const app = createApp();
const PROJ_TEST_DOMAIN = '@proj-test.pulseops.local';

async function createTestUser(prefix: string) {
  return prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}-${crypto.randomUUID()}${PROJ_TEST_DOMAIN}`,
      passwordHash: null,
      emailVerified: true,
    },
  });
}

describe('Projects, Environments & Environment API Keys', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await assertConnectedToTestDatabase(prisma);
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma);
    const testUsers = await prisma.user.findMany({
      where: { email: { endsWith: PROJ_TEST_DOMAIN } },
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
        await prisma.projectApiKey.deleteMany({
          where: { environment: { project: { workspaceId: { in: wsIds } } } },
        });
        await prisma.projectEnvironment.deleteMany({
          where: { project: { workspaceId: { in: wsIds } } },
        });
        await prisma.project.deleteMany({
          where: { workspaceId: { in: wsIds } },
        });
        await prisma.workspace.deleteMany({
          where: { id: { in: wsIds } },
        });
      }
      await prisma.user.deleteMany({
        where: { id: { in: userIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('auto-creates environments, prevents cross-workspace IDOR, and enforces member read-only permissions', async () => {
    const ownerA = await createTestUser('owner-a');
    const ownerB = await createTestUser('owner-b');
    const memberA = await createTestUser('member-a');

    const tokenA = generateAccessToken(ownerA.id);
    const tokenB = generateAccessToken(ownerB.id);
    const memberTokenA = generateAccessToken(memberA.id);

    const wsA = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Workspace A' });
    const wsAId = wsA.body.data.workspace.id as string;

    const wsB = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Workspace B' });
    const wsBId = wsB.body.data.workspace.id as string;

    await prisma.workspaceMember.create({
      data: { workspaceId: wsAId, userId: memberA.id, role: 'MEMBER' },
    });

    // Owner creates project -> 3 environments provisioned
    const projRes = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Payment Service', description: 'Core payments' });

    expect(projRes.status).toBe(201);
    const project = projRes.body.data.project;
    expect(project.environments).toHaveLength(3);
    const prodEnv = project.environments.find((e: { type: string }) => e.type === 'PRODUCTION');
    expect(prodEnv).toBeDefined();

    // Duplicate environment creation rejected
    const dupEnvRes = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects/${project.id}/environments`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ type: 'PRODUCTION' });
    expect(dupEnvRes.status).toBe(409);

    // Cross-workspace IDOR attempt: Owner B tries accessing Project A under Workspace B
    const idorRes = await request(app)
      .get(`/api/v1/workspaces/${wsBId}/projects/${project.id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(idorRes.status).toBe(404);

    // Cross-workspace direct access to Workspace A by Owner B -> 403
    const crossWsRes = await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${project.id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossWsRes.status).toBe(403);

    // Member can read projects, but cannot create projects or manage API keys
    const memberRead = await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${project.id}`)
      .set('Authorization', `Bearer ${memberTokenA}`);
    expect(memberRead.status).toBe(200);

    const memberCreateProj = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects`)
      .set('Authorization', `Bearer ${memberTokenA}`)
      .send({ name: 'Unauthorized Project' });
    expect(memberCreateProj.status).toBe(403);

    const memberCreateKey = await request(app)
      .post(
        `/api/v1/workspaces/${wsAId}/projects/${project.id}/environments/${prodEnv.id}/api-keys`,
      )
      .set('Authorization', `Bearer ${memberTokenA}`)
      .send({ name: 'member-key' });
    expect(memberCreateKey.status).toBe(403);
  });

  it('generates hashed API keys shown once, supports rotation/revocation, and blocks archived/expired/JWT keys', async () => {
    const owner = await createTestUser('key-owner');
    const token = generateAccessToken(owner.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Key Workspace' });
    const wsId = wsRes.body.data.workspace.id as string;

    const projRes = await request(app)
      .post(`/api/v1/workspaces/${wsId}/projects`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Orders API' });
    const project = projRes.body.data.project;
    const prodEnv = project.environments.find((e: { type: string }) => e.type === 'PRODUCTION');

    // Create API key -> rawKey returned once, never stored in plaintext
    const createKeyRes = await request(app)
      .post(`/api/v1/workspaces/${wsId}/projects/${project.id}/environments/${prodEnv.id}/api-keys`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'prod-ingest-1' });

    expect(createKeyRes.status).toBe(201);
    const { apiKey, rawKey } = createKeyRes.body.data as {
      apiKey: { id: string; keyPrefix: string; keyHash?: string };
      rawKey: string;
    };
    expect(rawKey.startsWith('po_live_')).toBe(true);
    expect(apiKey.keyHash).toBeUndefined();

    // List API keys never exposes keyHash or rawKey
    const listRes = await request(app)
      .get(`/api/v1/workspaces/${wsId}/projects/${project.id}/environments/${prodEnv.id}/api-keys`)
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.apiKeys[0].keyHash).toBeUndefined();

    // Verify active key derives workspace, project, and environment server-side
    const verified = await apiKeysService.verifyProjectApiKey(rawKey);
    expect(verified).toMatchObject({
      apiKeyId: apiKey.id,
      environmentId: prodEnv.id,
      environmentType: 'PRODUCTION',
      projectId: project.id,
      workspaceId: wsId,
    });

    // Human JWT cannot be confused for a project API key
    await expect(apiKeysService.verifyProjectApiKey(token)).rejects.toMatchObject({
      code: 'INVALID_API_KEY',
    });

    // Rotate key -> old key revoked, new key active
    const rotateRes = await request(app)
      .post(
        `/api/v1/workspaces/${wsId}/projects/${project.id}/environments/${prodEnv.id}/api-keys/${apiKey.id}/rotate`,
      )
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(rotateRes.status).toBe(201);
    const { apiKey: rotatedKey, rawKey: rotatedRawKey } = rotateRes.body.data;

    await expect(apiKeysService.verifyProjectApiKey(rawKey)).rejects.toMatchObject({
      code: 'API_KEY_REVOKED',
    });
    const verifiedRotated = await apiKeysService.verifyProjectApiKey(rotatedRawKey);
    expect(verifiedRotated.apiKeyId).toBe(rotatedKey.id);

    // Expired key rejected
    const expiredRaw = `po_live_${crypto.randomBytes(32).toString('base64url')}`;
    const expiredHash = crypto.createHash('sha256').update(expiredRaw).digest('hex');
    await prisma.projectApiKey.create({
      data: {
        environmentId: prodEnv.id,
        name: 'expired-key',
        keyPrefix: expiredRaw.slice(0, 16),
        keyHash: expiredHash,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    await expect(apiKeysService.verifyProjectApiKey(expiredRaw)).rejects.toMatchObject({
      code: 'API_KEY_EXPIRED',
    });

    // Archiving project blocks its API keys and management routes
    await request(app)
      .post(`/api/v1/workspaces/${wsId}/projects/${project.id}/archive`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await expect(apiKeysService.verifyProjectApiKey(rotatedRawKey)).rejects.toMatchObject({
      code: 'PROJECT_ARCHIVED',
    });

    const archivedProjGet = await request(app)
      .get(`/api/v1/workspaces/${wsId}/projects/${project.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(archivedProjGet.status).toBe(403);
  });
});
