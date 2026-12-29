import { KnowledgeCategory, KnowledgeState, Prisma } from '@prisma/client';
import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';
import { prisma as db } from '../../infrastructure/database/prisma';
import { storage } from './storage';
import { call, InvalidContent } from './processor';
const uuid = z.string().uuid();
const title = z.string().trim().min(1).max(140);
const category = z.nativeEnum(KnowledgeCategory);
const scope = z.object({ projectId: uuid.optional(), environmentId: uuid.optional() });
const pagination = {
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(30).default(12),
};
export const listQuery = scope
  .extend({
    ...pagination,
    category: category.optional(),
    state: z.nativeEnum(KnowledgeState).optional(),
  })
  .strict();
export const searchQuery = scope
  .extend({
    category: category.optional(),
    query: z.string().trim().min(1).max(500),
    limit: z.number().int().min(1).max(10).default(5),
    threshold: z.number().min(0).max(1).default(0.3),
    budget: z.number().int().min(100).max(24000).default(12000),
  })
  .strict();
export const metadata = z.object({ title, category }).strict();
const upload = scope.merge(metadata).strict();
export const missing = () => new AppError('Knowledge resource not found', 404, 'NOT_FOUND');
export const visible = (workspaceId: string): Prisma.KnowledgeDocumentWhereInput => ({
  workspaceId,
  archivedAt: null,
  workspace: { archivedAt: null },
  OR: [{ projectId: null }, { project: { archivedAt: null } }],
});
export async function authorized(workspaceId: string, s: z.infer<typeof scope>) {
  if (s.environmentId && !s.projectId) throw missing();
  if (
    s.projectId &&
    !(await db.project.findFirst({
      where: {
        id: s.projectId,
        workspaceId,
        archivedAt: null,
        ...(s.environmentId ? { environments: { some: { id: s.environmentId } } } : {}),
      },
    }))
  )
    throw missing();
  return { projectId: s.projectId ?? null, environmentId: s.environmentId ?? null, workspaceId };
}
const fields = {
  id: true,
  title: true,
  category: true,
  filename: true,
  mime: true,
  bytes: true,
  projectId: true,
  environmentId: true,
  createdAt: true,
  updatedAt: true,
  generation: true,
  active: true,
  state: true,
  uploader: { select: { name: true } },
  versions: {
    orderBy: { number: 'desc' },
    take: 1,
    select: {
      number: true,
      error: true,
      model: true,
      chunker: true,
      chunkCount: true,
      finishedAt: true,
    },
  },
} satisfies Prisma.KnowledgeDocumentSelect;
export async function detail(workspaceId: string, id: string) {
  const doc = await db.knowledgeDocument.findFirst({
    where: { ...visible(workspaceId), id },
    select: fields,
  });
  if (!doc) throw missing();
  return doc;
}
export async function list(workspaceId: string, q: z.infer<typeof listQuery>) {
  await authorized(workspaceId, q);
  const where = {
    ...visible(workspaceId),
    projectId: q.projectId,
    environmentId: q.environmentId,
    category: q.category,
    state: q.state,
  };
  const [items, total, groups, chunks] = await db.$transaction([
    db.knowledgeDocument.findMany({
      where,
      select: fields,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
    db.knowledgeDocument.count({ where }),
    db.knowledgeDocument.groupBy({
      by: ['state'],
      orderBy: { state: 'asc' },
      where: visible(workspaceId),
      _count: true,
      _sum: { bytes: true },
    }),
    db.knowledgeDocumentVersion.aggregate({
      where: { state: 'READY', document: visible(workspaceId) },
      _sum: { chunkCount: true },
    }),
  ]);
  return { items, total, groups, chunks: chunks._sum.chunkCount ?? 0 };
}
export async function previews(workspaceId: string, id: string, page: number) {
  const doc = await detail(workspaceId, id);
  if (!doc.active) return [];
  return db.knowledgeChunk.findMany({
    where: {
      version: {
        documentId: id,
        document: visible(workspaceId),
        number: doc.active,
        state: 'READY',
      },
    },
    orderBy: { sequence: 'asc' },
    take: 10,
    skip: (page - 1) * 10,
  });
}
export const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const formats: Record<string, string[]> = {
  '.md': ['text/markdown', 'text/plain', 'text/x-markdown'],
  '.txt': ['text/plain'],
  '.pdf': ['application/pdf'],
};
export async function create(
  workspaceId: string,
  userId: string,
  body: unknown,
  file?: Express.Multer.File,
) {
  if (file && file.size > 2097152) throw new AppError('File exceeds 2 MiB', 413, 'UPLOAD_INVALID');
  const input = upload.parse(body);
  const location = await authorized(workspaceId, input);
  const invalid = new AppError('Expected UTF-8 text, Markdown or a text PDF', 400, 'INVALID_FILE');
  if (
    !file ||
    !file.size ||
    [...file.originalname].some((c) => c.charCodeAt(0) < 32) ||
    /[\\/:]|\.\./.test(file.originalname)
  )
    throw invalid;
  const ext = extname(file.originalname).toLowerCase();
  if (!formats[ext]?.includes(file.mimetype)) throw invalid;
  if (ext === '.pdf') {
    if (
      !file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-')) ||
      !file.buffer.subarray(-1024).includes('%%EOF') ||
      /\/(JavaScript|JS|EmbeddedFiles|Launch|OpenAction)\b/.test(file.buffer.toString('latin1'))
    )
      throw invalid;
  } else {
    let text;
    try {
      text = new TextDecoder('utf8', { fatal: true }).decode(file.buffer);
    } catch {
      throw invalid;
    }
    if (!text.trim() || text.includes('\0') || /^(?:MZ|%PDF-|#!|\x7fELF)/.test(text)) throw invalid;
  }
  const filename =
    file.originalname
      .slice(0, -ext.length)
      .replace(/[^a-zA-Z0-9._ -]/g, '_')
      .slice(0, 120) + ext;
  const storageKey = randomUUID(),
    checksum = hash(file.buffer);
  await storage.put(storageKey, file.buffer);
  try {
    return await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;
      const totals = await tx.knowledgeDocument.aggregate({
        where: { workspaceId, state: { not: 'ARCHIVED' } },
        _sum: { bytes: true },
        _count: true,
      });
      if (
        totals._count >= env.KNOWLEDGE_LIMIT ||
        (totals._sum.bytes ?? 0) + file.size > env.KNOWLEDGE_MB * 1048576
      )
        throw new AppError('Workspace knowledge quota exceeded', 409, 'QUOTA');
      if (
        await tx.knowledgeDocument.findFirst({ where: { ...location, checksum, archivedAt: null } })
      )
        throw new AppError('Already uploaded in this scope', 409, 'DUPLICATE');
      return tx.knowledgeDocument.create({
        data: {
          ...location,
          title: input.title,
          category: input.category,
          userId,
          storageKey,
          checksum,
          filename,
          mime: file.mimetype,
          bytes: file.size,
          versions: { create: { number: 1, jobs: { create: {} } } },
        },
        select: fields,
      });
    });
  } catch (error) {
    // Unknown commit outcomes are reconciled by the storage sweep.
    if (error instanceof AppError) await storage.remove(storageKey);
    throw error;
  }
}
export async function change(
  workspaceId: string,
  id: string,
  action: 'retry' | 'reindex' | 'archive' | 'edit',
  body?: unknown,
) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "KnowledgeDocument" WHERE id=${id}::uuid AND "workspaceId"=${workspaceId}::uuid FOR UPDATE`;
    const doc = await tx.knowledgeDocument.findFirst({ where: { ...visible(workspaceId), id } });
    if (!doc) throw missing();
    if (action === 'edit')
      return tx.knowledgeDocument.update({
        where: { id },
        data: metadata.parse(body),
        select: fields,
      });
    if (action === 'archive') {
      await tx.knowledgeDocument.update({
        where: { id },
        data: { archivedAt: new Date(), state: 'DELETING', active: null },
      });
      const versions = await tx.knowledgeDocumentVersion.findMany({ where: { documentId: id } });
      await tx.knowledgeDocumentVersion.updateMany({
        where: { documentId: id },
        data: { state: 'DELETING' },
      });
      await tx.documentProcessingJob.createMany({
        data: versions.map((v) => ({ versionId: v.id, cleanup: true })),
      });
      return { id };
    }
    if (doc.state !== (action === 'retry' ? 'FAILED' : 'READY'))
      throw new AppError('Document state changed', 409, 'CONFLICT');
    const number = doc.generation + 1;
    return tx.knowledgeDocument.update({
      where: { id },
      data: {
        generation: number,
        state: 'QUEUED',
        versions: { create: { number, jobs: { create: {} } } },
      },
      select: fields,
    });
  });
}
export async function retrieve(
  workspaceId: string,
  userId: string,
  q: z.infer<typeof searchQuery>,
) {
  const start = Date.now();
  // Reusable contract for trusted callers. Never accept a user ID from the request body.
  q = searchQuery.parse(q);
  if (
    !(await db.workspaceMember.findFirst({
      where: { workspaceId, userId, workspace: { archivedAt: null } },
      select: { id: true },
    }))
  )
    throw missing();
  const location = await authorized(workspaceId, q);
  const where: Prisma.KnowledgeDocumentWhereInput = {
    ...visible(workspaceId),
    workspace: { archivedAt: null, members: { some: { userId } } },
    category: q.category,
    AND: [
      { OR: [{ projectId: null }, { projectId: location.projectId }] },
      { OR: [{ environmentId: null }, { environmentId: location.environmentId }] },
    ],
  };
  const versions = await db.knowledgeDocumentVersion.findMany({
    where: { state: 'READY', document: where },
    select: { id: true },
    take: 200,
  });
  const hits = z
    .array(z.object({ id: uuid, versionId: uuid, documentId: uuid, score: z.number().finite() }))
    .max(30);
  let matches: z.infer<typeof hits> = [];
  if (versions.length)
    try {
      matches = await call(
        'search',
        {
          ...location,
          query: q.query,
          limit: q.limit * 3,
          threshold: q.threshold,
          versions: versions.map((v) => v.id),
        },
        hits,
      );
    } catch (e) {
      if (e instanceof InvalidContent) throw new AppError('Shorten your query', 400, 'QUERY_LIMIT');
      throw e;
    }
  const rows = await db.knowledgeChunk.findMany({
    where: { id: { in: matches.map((m) => m.id) }, version: { state: 'READY', document: where } },
    include: {
      version: { include: { document: { select: { id: true, title: true, active: true } } } },
    },
  });
  const results = [];
  let remaining = q.budget;
  for (const m of matches) {
    const row = rows.find(
      (r) => r.id === m.id && r.versionId === m.versionId && r.version.documentId === m.documentId,
    );
    if (!row || row.version.number !== row.version.document.active || m.score < q.threshold)
      continue;
    const content = row.content.slice(0, remaining);
    results.push({
      ...m,
      content,
      title: row.version.document.title,
      page: row.page,
      heading: row.heading,
      version: row.version.number,
      sequence: row.sequence,
      citation: 'kb:' + m.documentId + ':' + row.version.number + ':' + row.id,
    });
    remaining -= content.length;
    if (remaining <= 0 || results.length === q.limit) break;
  }
  return {
    results,
    empty: !results.length,
    limited: remaining === 0,
    durationMs: Date.now() - start,
  };
}
