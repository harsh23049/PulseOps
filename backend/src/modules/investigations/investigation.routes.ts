import { visible } from '../knowledge-base/knowledge.service';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma as db } from '../../infrastructure/database/prisma';
import { asyncHandler } from '../../utils/asyncHandler';
import { AppError } from '../../utils/AppError';
import { sendSuccess } from '../../utils/apiResponse';
import { authorizeWorkspace as allow } from '../../middleware/authorizeWorkspace';
import { createAuthRateLimiter } from '../../middleware/rateLimiters';
import { detail } from '../incidents/incidents.repository';
import { availability, requestRun, conflict } from './investigation.service';

export const investigations = Router({ mergeParams: true });
const router = investigations;
const uuid = z.string().uuid();
const manage = allow('incident:manage');
const limit = createAuthRateLimiter({
  byWorkspace: true,
  limit: 20,
  windowMs: 60000,
  message: 'Investigation request limit reached',
});
const scope = (req: Request) => ({
  workspaceId: req.workspaceContext!.workspaceId,
  incidentId: uuid.parse(req.params.incidentId),
});
const where = (req: Request) => ({ ...scope(req), id: uuid.parse(req.params.id) });
const missing = () => new AppError('Investigation unavailable', 404, 'NOT_FOUND');
const empty = z.object({}).strict();
const settings = z
  .object({
    severities: z.array(z.enum(['CRITICAL', 'WARNING', 'INFO'])).max(3),
    dailyTokens: z.number().int().min(36096).max(5000000).optional(),
    dailyLimit: z.number().int().min(1).max(50),
    intervalMinutes: z.number().int().min(15).max(1440),
    review: z.boolean(),
  })
  .strict();
router.use(
  allow('incident:read'),
  asyncHandler(async (req, _res, next) => {
    const { workspaceId, incidentId } = scope(req);
    await detail(workspaceId, incidentId);
    next();
  }),
);
export const settingsRouter = Router({ mergeParams: true });
settingsRouter.use(allow('incident:read'));
settingsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { workspaceId } = req.workspaceContext!;
    const config = await db.investigationSettings.findUnique({ where: { workspaceId } });
    sendSuccess(res, {
      ...(await availability()),
      config: config ?? { severities: [], dailyLimit: 10, intervalMinutes: 60, review: false },
    });
  }),
);
settingsRouter.put(
  '/',
  manage,
  limit,
  asyncHandler(async (req, res) => {
    const { workspaceId } = req.workspaceContext!;
    if (Array.isArray(req.body?.severities) && req.body.severities.length > 3)
      throw new AppError('Too many severities', 400, 'VALIDATION_ERROR');
    const data = settings.parse(req.body);
    sendSuccess(
      res,
      await db.investigationSettings.upsert({
        where: { workspaceId },
        create: { workspaceId, ...data },
        update: { ...data, enabledSince: new Date() },
      }),
    );
  }),
);
router.use('/settings', settingsRouter);
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page);
    sendSuccess(
      res,
      await db.incidentInvestigation.findMany({
        where: scope(req),
        omit: { result: true },
        include: { requester: { select: { name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
        skip: (page - 1) * 20,
      }),
    );
  }),
);
router.post(
  ['/', '/:id/retry'],
  manage,
  limit,
  asyncHandler(async (req, res) => {
    empty.parse(req.body ?? {});
    const { workspaceId, incidentId } = scope(req);
    if (
      req.params.id &&
      !(await db.incidentInvestigation.findFirst({ where: { ...where(req), status: 'FAILED' } }))
    )
      throw missing();
    sendSuccess(res, await requestRun(workspaceId, incidentId, req.user!.id), 202);
  }),
);
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const row = await db.incidentInvestigation.findFirst({
      where: where(req),
      include: {
        evidence: { orderBy: { label: 'asc' } },
        executions: true,
        feedback: {
          include: { author: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        },
      },
    });
    if (!row) throw missing();
    const chunks = row.evidence.filter((e) => e.kind === 'KNOWLEDGE_CHUNK');
    const live = await db.knowledgeChunk.findMany({
      where: {
        id: { in: chunks.map((e) => e.reference.split(':')[3]) },
        version: { state: 'READY', document: visible(row.workspaceId) },
      },
      select: {
        id: true,
        version: { select: { number: true, document: { select: { active: true } } } },
      },
    });
    sendSuccess(res, {
      ...row,
      evidence: row.evidence.map((e) => ({
        ...e,
        unavailable:
          e.kind === 'KNOWLEDGE_CHUNK' &&
          !live.some(
            (c) =>
              c.id === e.reference.split(':')[3] && c.version.number === c.version.document.active,
          ),
      })),
    });
  }),
);
router.post(
  '/:id/cancel',
  manage,
  asyncHandler(async (req, res) => {
    empty.parse(req.body ?? {});
    const now = new Date();
    const filter = where(req);
    await db.$transaction(async (tx) => {
      const result = await tx.incidentInvestigation.updateMany({
        where: { ...filter, completedAt: null },
        data: { status: 'CANCELLED', completedAt: now },
      });
      if (!result.count) throw conflict();
      await tx.investigationExecution.updateMany({
        where: { investigationId: filter.id, endedAt: null },
        data: { endedAt: now, error: 'CANCELLED' },
      });
    });
    sendSuccess(res, { cancelled: true });
  }),
);
router.post(
  '/:id/feedback',
  limit,
  asyncHandler(async (req, res) => {
    const data = z
      .object({
        action: z.enum(['HELPFUL', 'UNHELPFUL', 'NOTE', 'ACCEPT', 'REJECT', 'CONFIRM']),
        notes: z.string().trim().min(1).max(1000).optional(),
        hypothesis: z.number().int().min(0).max(2).optional(),
      })
      .strict()
      .parse(req.body);
    const review = ['ACCEPT', 'REJECT', 'CONFIRM'].includes(data.action);
    if (review && req.workspaceContext!.role === 'MEMBER')
      throw new AppError('Review requires administrator', 403, 'FORBIDDEN');
    const row = await db.incidentInvestigation.findFirst({
      where: { ...where(req), status: 'COMPLETED' },
    });
    if (!row) throw missing();
    const hypotheses = z.object({ hypotheses: z.array(z.unknown()) }).parse(row.result).hypotheses;
    if (
      review !== (data.hypothesis !== undefined) ||
      (data.hypothesis !== undefined && !hypotheses[data.hypothesis]) ||
      (data.action === 'NOTE' && !data.notes)
    )
      throw conflict();
    sendSuccess(
      res,
      await db.investigationFeedback.create({
        data: { ...data, investigationId: row.id, authorId: req.user!.id },
      }),
      201,
    );
  }),
);
