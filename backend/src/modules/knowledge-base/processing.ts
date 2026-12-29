import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { z } from 'zod';
import { prisma as db } from '../../infrastructure/database/prisma';
import { env } from '../../config/env';
import { call, InvalidContent } from './processor';
import { hash } from './knowledge.service';
import { storage } from './storage';
const indexed = z.object({
  model: z.string().min(1).max(128),
  chunker: z.string().max(80),
  embeddingMs: z.number(),
  chunks: z
    .array(
      z.object({
        id: z.string().uuid(),
        heading: z.string().max(240).nullable(),
        page: z.number().int().positive().nullable(),
        checksum: z.string().length(64),
        content: z.string().min(1).max(32000),
      }),
    )
    .min(1)
    .max(256),
});
export async function dueKnowledge(now: Date) {
  // One oldest due job per tenant, ordered across tenants.
  return db.$queryRaw<{ id: string }[]>`SELECT id FROM (
 SELECT DISTINCT ON (d."workspaceId") j.id,j.due FROM "DocumentProcessingJob" j
 JOIN "KnowledgeDocumentVersion" v ON j."versionId"=v.id
 JOIN "KnowledgeDocument" d ON v."documentId"=d.id
 WHERE j."finishedAt" IS NULL AND j.due<=${now}
 AND NOT EXISTS (
  SELECT 1 FROM "DocumentProcessingJob" busy
  JOIN "KnowledgeDocumentVersion" bv ON bv.id=busy."versionId"
  JOIN "KnowledgeDocument" bd ON bd.id=bv."documentId"
  WHERE bd."workspaceId"=d."workspaceId" AND busy."finishedAt" IS NULL
    AND busy.lease IS NOT NULL AND busy.due>${now}
 )
 ORDER BY d."workspaceId",j.due,j.id) candidates ORDER BY due,id LIMIT 50`;
}
async function claim(id: string) {
  return db.$transaction(async (tx) => {
    const job = await tx.documentProcessingJob.findUnique({
      where: { id },
      include: { version: { include: { document: true } } },
    });
    if (!job || job.finishedAt || job.due > new Date()) return;
    const doc = job.version.document;
    const workspaceId = doc.workspaceId;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;
    const now = new Date();
    if (
      await tx.documentProcessingJob.findFirst({
        where: {
          finishedAt: null,
          lease: { not: null },
          due: { gt: now },
          version: { document: { workspaceId } },
        },
      })
    )
      return;
    await tx.$executeRaw`SELECT id FROM "KnowledgeDocument" WHERE id=${doc.id}::uuid FOR UPDATE`;
    const current = await tx.knowledgeDocument.findUniqueOrThrow({ where: { id: doc.id } });
    if (
      !job.cleanup &&
      (current.archivedAt ||
        current.generation !== job.version.number ||
        current.active === job.version.number)
    ) {
      await tx.documentProcessingJob.update({ where: { id }, data: { finishedAt: now } });
      return;
    }
    const lease = randomUUID();
    const claimed = await tx.documentProcessingJob.updateMany({
      where: { id, finishedAt: null, due: { lte: now } },
      data: { lease, due: new Date(+now + 90000), startedAt: now, attempts: { increment: 1 } },
    });
    if (!claimed.count) return;
    if (!job.cleanup) {
      await tx.knowledgeDocument.update({ where: { id: doc.id }, data: { state: 'PROCESSING' } });
      await tx.knowledgeDocumentVersion.update({
        where: { id: job.versionId },
        data: { state: 'PROCESSING' },
      });
    }
    return { ...job, lease, doc: current };
  });
}
export async function processKnowledge(id: string) {
  const job = await claim(id);
  if (!job) return;
  const { doc, versionId, lease, version, cleanup } = job;
  const { workspaceId, projectId, environmentId } = doc;
  const source = { workspaceId, projectId, environmentId, documentId: doc.id, versionId };
  const now = () => new Date();
  try {
    let result: z.infer<typeof indexed> | undefined;
    if (cleanup) {
      if (doc.active === version.number) throw Error();
      await call(
        'remove',
        { ...source, model: version.model },
        z.object({ removed: z.literal(true) }),
      );
      if (doc.archivedAt) await storage.remove(doc.storageKey);
    } else {
      const file = await storage.get(doc.storageKey);
      if (hash(file) !== doc.checksum) throw Error();
      result = await call(
        'index',
        { ...source, data: file.toString('base64'), kind: extname(doc.filename).slice(1) },
        indexed,
      );
      if (result.chunks.some((c) => hash(c.content) !== c.checksum)) throw Error();
      console.info({
        event: 'knowledge.indexed',
        count: result.chunks.length,
        embeddingMs: result.embeddingMs,
      });
    }
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "KnowledgeDocument" WHERE id=${doc.id}::uuid FOR UPDATE`;
      const current = await tx.knowledgeDocument.findUniqueOrThrow({ where: { id: doc.id } });
      const done = await tx.documentProcessingJob.updateMany({
        where: { id, lease, finishedAt: null },
        data: { finishedAt: now(), lease: null, error: null },
      });
      if (!done.count) {
        if (
          result &&
          (current.archivedAt || current.generation !== version.number) &&
          current.active !== version.number
        )
          await tx.documentProcessingJob.create({ data: { versionId, cleanup: true } });
        return;
      }
      if (!result) {
        await tx.knowledgeDocumentVersion.update({
          where: { id: versionId },
          data: {
            state: current.archivedAt || version.state !== 'FAILED' ? 'ARCHIVED' : 'FAILED',
            finishedAt: now(),
          },
        });
        await tx.knowledgeChunk.deleteMany({ where: { versionId } });
        if (current.archivedAt) {
          if (
            !(await tx.knowledgeDocumentVersion.count({
              where: { documentId: doc.id, state: { not: 'ARCHIVED' } },
            }))
          )
            await tx.knowledgeDocument.update({
              where: { id: doc.id },
              data: { state: 'ARCHIVED' },
            });
        }
        return;
      }
      if (current.archivedAt || current.generation !== version.number) {
        await tx.documentProcessingJob.create({ data: { versionId, cleanup: true } });
        return;
      }
      if (current.active) {
        const previous = await tx.knowledgeDocumentVersion.update({
          where: { documentId_number: { documentId: doc.id, number: current.active } },
          data: { state: 'DELETING' },
        });
        await tx.documentProcessingJob.create({ data: { versionId: previous.id, cleanup: true } });
      }
      await tx.knowledgeChunk.createMany({
        data: result.chunks.map((c, sequence) => ({ ...c, sequence, versionId })),
      });
      await tx.knowledgeDocumentVersion.update({
        where: { id: versionId },
        data: {
          state: 'READY',
          finishedAt: now(),
          chunkCount: result.chunks.length,
          model: result.model,
          chunker: result.chunker,
        },
      });
      await tx.knowledgeDocument.update({
        where: { id: doc.id },
        data: { active: version.number, state: 'READY' },
      });
    });
  } catch (error) {
    const permanent = error instanceof InvalidContent;
    const terminal = !cleanup && (permanent || job.attempts + 1 >= env.JOB_ATTEMPTS);
    const message = permanent
      ? 'Unsupported, empty or oversized document content'
      : 'Processing unavailable. Please retry.';
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "KnowledgeDocument" WHERE id=${doc.id}::uuid FOR UPDATE`;
      const changed = await tx.documentProcessingJob.updateMany({
        where: { id, lease, finishedAt: null },
        data: {
          lease: null,
          error: message,
          finishedAt: terminal ? now() : null,
          due: new Date(Date.now() + Math.min(60000, 500 * 2 ** Math.min(8, job.attempts))),
        },
      });
      if (!changed.count || !terminal) return;
      const failed = await tx.knowledgeDocument.updateMany({
        where: { id: doc.id, archivedAt: null, generation: version.number },
        data: { state: 'FAILED' },
      });
      if (failed.count)
        await tx.knowledgeDocumentVersion.update({
          where: { id: versionId },
          data: { state: 'FAILED', error: message, finishedAt: now() },
        });
      await tx.documentProcessingJob.create({ data: { versionId, cleanup: true } });
    });
    if (!terminal) throw error;
  }
}
