import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import request from 'supertest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { prisma as db } from '../../infrastructure/database/prisma';
import { createApp } from '../../app';
import { generateAccessToken } from '../auth/auth.crypto';
import { env } from '../../config/env';
import { storage } from './storage';
import { processKnowledge } from './processing';
import * as processor from './processor';
import { hash } from './knowledge.service';
const app = createApp();
const workspaceId = randomUUID();
const base = '/api/v1/workspaces/' + workspaceId + '/knowledge';
const users = [randomUUID(), randomUUID(), randomUUID()];
const [owner, member, other] = users.map((user) => 'Bearer ' + generateAccessToken(user, user));
const scope = { version: { document: { workspaceId } } };
beforeAll(async () => {
  await assertConnectedToTestDatabase(db);
  env.KNOWLEDGE_SECRET = randomUUID();
  for (const id of users)
    await db.user.create({
      data: {
        id,
        name: 'Fixture',
        email: id + '@kb.local',
        sessions: {
          create: {
            refreshTokenHash: randomUUID(),
            sessionFamilyId: id,
            expiresAt: new Date(Date.now() + 600000),
          },
        },
      },
    });
  await db.workspace.create({
    data: {
      id: workspaceId,
      name: 'Test',
      slug: workspaceId,
      members: {
        create: [
          { userId: users[0], role: 'OWNER' },
          { userId: users[1], role: 'MEMBER' },
        ],
      },
    },
  });
});
afterAll(async () => {
  await assertConnectedToTestDatabase(db);
  for (const doc of await db.knowledgeDocument.findMany({ where: { workspaceId } }))
    await storage.remove(doc.storageKey);
  await db.knowledgeChunk.deleteMany({ where: scope });
  await db.documentProcessingJob.deleteMany({ where: scope });
  await db.knowledgeDocumentVersion.deleteMany({ where: { document: { workspaceId } } });
  await db.knowledgeDocument.deleteMany({ where: { workspaceId } });
  await db.workspace.delete({ where: { id: workspaceId } });
  await db.user.deleteMany({ where: { id: { in: users } } });
});
const upload = (
  name = 'run.md',
  data = Buffer.from('hello'),
  mime = 'text/markdown',
  auth = owner,
) =>
  request(app)
    .post(base)
    .set('Authorization', auth)
    .field('title', 'Runbook')
    .field('category', 'RUNBOOK')
    .attach('file', data, { filename: name, contentType: mime });
it.each([
  ['run.exe', 'text/plain', 'hello'],
  ['bad.pdf', 'application/pdf', 'invalid'],
  ['test.txt', 'text/plain', 'x\0'],
  ['test.md', 'application/json', '{}'],
  ['bad.pdf', 'application/pdf', '%PDF-1.4 /JavaScript %%EOF'],
  ['empty.txt', 'text/plain', ' '],
])('rejects unsafe %s', async (name, type, data) => {
  await upload(name, Buffer.from(data), type).expect(400);
});
it('rejects traversal and refuses non-UUID storage references', async () => {
  const body =
    '--abc\r\nContent-Disposition: form-data; name="title"\r\n\r\nTitle\r\n--abc\r\nContent-Disposition: form-data; name="category"\r\n\r\nGENERAL\r\n--abc\r\nContent-Disposition: form-data; name="file"; filename="../bad.txt"\r\nContent-Type: text/plain\r\n\r\ntext\r\n--abc--\r\n';
  await request(app)
    .post(base)
    .set('Authorization', owner)
    .set('Content-Type', 'multipart/form-data; boundary=abc')
    .send(body)
    .expect(400);
  expect(() => storage.get('../bad')).toThrow();
});
it('enforces upload bounds and workspace permissions', async () => {
  await upload('big.md', Buffer.alloc(2097153)).expect(413);
  await upload(undefined, undefined, undefined, member).expect(403);
  await request(app).get(base).set('Authorization', other).expect(403);
  await request(app).get(base).expect(401);
  await request(app).get(base).set('Authorization', member).expect(200);
});
it('rejects client-supplied workspace IDs and excess search budgets', async () => {
  for (const value of [{ workspaceId }, { limit: 100 }, { budget: 25000 }])
    await request(app)
      .post(base + '/search')
      .set('Authorization', owner)
      .send({ ...value, query: 'checkout' })
      .expect(400);
  await request(app)
    .post(base + '/search')
    .set('Authorization', owner)
    .send({ projectId: randomUUID(), query: 'checkout' })
    .expect(404);
});
it('serializes duplicates, hides storage references and applies quotas', async () => {
  const responses = await Promise.all([upload(), upload()]);
  expect(responses.map((r) => r.status).sort()).toEqual([202, 409]);
  expect(responses.find((r) => r.status === 202)!.body.data).not.toHaveProperty('storageKey');
  const original = env.KNOWLEDGE_LIMIT;
  try {
    env.KNOWLEDGE_LIMIT = 1;
    await upload('other.md', Buffer.from('other')).expect(409);
  } finally {
    env.KNOWLEDGE_LIMIT = original;
  }
});
it('fences concurrent archive while extraction is in flight', async () => {
  const { id } = (await upload('flight.md', Buffer.from('flight')).expect(202)).body.data;
  const job = await db.documentProcessingJob.findFirstOrThrow({
    where: { version: { documentId: id } },
  });
  const spy = vi.spyOn(processor, 'call').mockImplementation(async () => {
    await request(app)
      .delete(base + '/' + id)
      .set('Authorization', owner)
      .expect(200);
    return {
      model: 'test',
      chunker: 'test',
      embeddingMs: 1,
      chunks: [
        {
          id: randomUUID(),
          content: 'flight',
          checksum: hash('flight'),
          heading: null,
          page: null,
        },
      ],
    };
  });
  try {
    await processKnowledge(job.id);
    await request(app)
      .get(base + '/' + id)
      .set('Authorization', owner)
      .expect(404);
    expect(await db.knowledgeChunk.count({ where: { versionId: job.versionId } })).toBe(0);
  } finally {
    spy.mockRestore();
  }
});
it('recovers expired leases, deduplicates processing and excludes orphan hits', async () => {
  const { id } = (await upload('retry.md', Buffer.from('retry')).expect(202)).body.data;
  const job = await db.documentProcessingJob.findFirstOrThrow({
    where: { version: { documentId: id } },
  });
  const chunk = randomUUID();
  const spy = vi
    .spyOn(processor, 'call')
    .mockRejectedValueOnce(Error('partial upsert'))
    .mockResolvedValueOnce({
      model: 'test',
      chunker: 'test',
      embeddingMs: 1,
      chunks: [{ id: chunk, content: 'retry', checksum: hash('retry'), heading: null, page: null }],
    });
  try {
    await expect(processKnowledge(job.id)).rejects.toThrow();
    await db.documentProcessingJob.update({
      where: { id: job.id },
      data: { due: new Date(0), lease: randomUUID() },
    });
    await Promise.all([processKnowledge(job.id), processKnowledge(job.id)]);
    await processKnowledge(job.id);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await db.knowledgeChunk.count({ where: { versionId: job.versionId } })).toBe(1);
    spy.mockResolvedValueOnce([
      { id: chunk, versionId: randomUUID(), documentId: id, score: 0.9 },
      { id: randomUUID(), versionId: job.versionId, documentId: id, score: 0.8 },
    ]);
    const response = await request(app)
      .post(base + '/search')
      .set('Authorization', member)
      .send({ query: 'retry' })
      .expect(200);
    expect(response.body.data.empty).toBe(true);
  } finally {
    spy.mockRestore();
  }
});
