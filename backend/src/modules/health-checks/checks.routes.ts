import { env } from '../../config/env';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../infrastructure/database/prisma';
import { authenticateSession } from '../../middleware/authenticate';
import { authorizeWorkspace } from '../../middleware/authorizeWorkspace';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/apiResponse';
import { authorizeEnvironment } from '../alerts/alerts.service';
import { page, uuid } from '../incidents/incidents.validation';
import { filters, history, range } from './checks.validation';
import { find, save, hidden } from './checks.service';
import { analytics, bounds } from './analytics';

export const checksRouter = Router({ mergeParams: true });
const read = authorizeWorkspace('project:read'),
  manage = authorizeWorkspace('check:manage');
checksRouter.use(authenticateSession);
const get = async (req: Request) =>
  find(await authorizeEnvironment(req.params), uuid.parse(req.params.checkId));
const pagination = ({ page, limit }: { page: number; limit: number }) => ({
  take: limit,
  skip: (page - 1) * limit,
});
checksRouter.post(
  '/',
  manage,
  asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await save(
        req.workspaceContext!.workspaceId,
        await authorizeEnvironment(req.params),
        req.body,
      ),
      201,
    ),
  ),
);
checksRouter.get(
  '/',
  read,
  asyncHandler(async (req, res) => {
    const environmentId = await authorizeEnvironment(req.params);
    const q = filters.parse(req.query);
    const scope = { environmentId, archivedAt: null };
    const where = { ...scope, state: q.state, severity: q.severity };
    const items = await prisma.healthCheck.findMany({
      where,
      omit: hidden,
      ...pagination(q),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { results: { take: 1, orderBy: { executedAt: 'desc' } } },
    });
    const [total, states, recent, stats] = await Promise.all([
      prisma.healthCheck.count({ where }),
      prisma.healthCheck.groupBy({ by: ['state'], where: scope, _count: true }),
      prisma.incident.findMany({
        where: { healthCheck: { environmentId } },
        take: 5,
        orderBy: [{ detectedAt: 'desc' }, { id: 'desc' }],
        select: { id: true, title: true, status: true },
      }),
      analytics(
        environmentId,
        items.map((i) => i.id),
        q.range,
      ),
    ]);
    return sendSuccess(res, {
      items: items.map((i) => ({ ...i, analytics: stats.find((s) => s.id === i.id) })),
      total,
      states,
      limits: {
        intervalSeconds: env.CHECK_MIN_INTERVAL_SECONDS,
        timeoutMs: env.CHECK_MAX_TIMEOUT_MS,
      },
      recent,
      page: q.page,
      limit: q.limit,
    });
  }),
);
checksRouter.get(
  '/:checkId',
  read,
  asyncHandler(async (req, res) => sendSuccess(res, await get(req))),
);
const update = (archive: boolean) =>
  asyncHandler(async (req, res) => {
    const row = await get(req);
    return sendSuccess(
      res,
      await save(req.workspaceContext!.workspaceId, row.environmentId, req.body, row, archive),
    );
  });
checksRouter.patch('/:checkId', manage, update(false));
checksRouter.delete('/:checkId', manage, update(true));
checksRouter.get(
  '/:checkId/analytics',
  read,
  asyncHandler(async (req, res) => {
    const c = await get(req);
    const q = z.object({ range }).strict().parse(req.query);
    return sendSuccess(res, (await analytics(c.environmentId, [c.id], q.range))[0]);
  }),
);
checksRouter.get(
  '/:checkId/results',
  read,
  asyncHandler(async (req, res) => {
    const c = await get(req);
    const q = history.parse(req.query);
    const where = { checkId: c.id, failure: q.failure, executedAt: bounds(q.range, new Date()) };
    const items = await prisma.healthCheckResult.findMany({
      where,
      ...pagination(q),
      orderBy: [{ executedAt: 'desc' }, { id: 'desc' }],
    });
    return sendSuccess(res, {
      items,
      total: await prisma.healthCheckResult.count({ where }),
      page: q.page,
      limit: q.limit,
    });
  }),
);
checksRouter.get(
  '/:checkId/incidents',
  read,
  asyncHandler(async (req, res) => {
    const c = await get(req);
    const q = page.parse(req.query);
    const where = { healthCheckId: c.id };
    const items = await prisma.incident.findMany({
      where,
      ...pagination(q),
      orderBy: [{ detectedAt: 'desc' }, { id: 'desc' }],
    });
    return sendSuccess(res, { items, total: await prisma.incident.count({ where }), ...q });
  }),
);
