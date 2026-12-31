import { z } from 'zod';
import { prisma as db } from '../../infrastructure/database/prisma';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/apiResponse';
import { requireMail } from '../mail/delivery';
import { budget } from '../investigations/budget';

export const resend = asyncHandler(async (req, res) => {
  requireMail();
  const ctx = req.workspaceContext!;
  const inv = await db.workspaceInvitation.findFirst({
    where: {
      id: z.string().uuid().parse(req.params.invitationId),
      workspaceId: ctx.workspaceId,
      status: 'PENDING',
      expiresAt: { gt: new Date() },
      ...(ctx.role === 'ADMIN' ? { role: 'MEMBER' } : {}),
    },
  });
  if (!inv) throw new AppError('Invitation unavailable', 404, 'NOT_FOUND');
  await db.mailDelivery.create({ data: { purpose: 'INVITE', invitationId: inv.id } });
  sendSuccess(res, { queued: true }, 202);
});
export const overview = asyncHandler(async (req, res) => {
  const start = performance.now();
  const workspaceId = req.workspaceContext!.workspaceId;
  const { hours, projectId, environmentId, setup } = z
    .object({
      setup: z.literal('1').optional(),
      hours: z.enum(['1', '24', '168']).default('24'),
      projectId: z.string().uuid().optional(),
      environmentId: z.string().uuid().optional(),
    })
    .strict()
    .parse(req.query);
  const now = new Date(),
    since = new Date(+now - Number(hours) * 3600000);
  const project = { workspaceId, archivedAt: null, id: projectId };
  const environment = { project, id: environmentId };
  const source = { environment };
  const unresolved = { OR: [{ rule: source }, { healthCheck: source }], resolvedAt: null };
  const environments = await db.projectEnvironment.count({ where: environment });
  if ((projectId || environmentId) && !environments)
    throw new AppError('Scope unavailable', 404, 'NOT_FOUND');
  if (setup && environmentId) {
    const [rules, checks, first] = await Promise.all([
      db.alertRule.count({ where: { ...source, archivedAt: null, enabled: true } }),
      db.healthCheck.count({ where: { ...source, archivedAt: null, enabled: true } }),
      db.telemetryEvent.findFirst({
        where: { workspaceId, projectId, environmentId },
        select: { createdAt: true },
      }),
    ]);
    sendSuccess(res, { rules, checks, received: !!first });
    return;
  }
  const [metrics] = await db.$queryRaw<
    {
      requests: number;
      errors: number;
      average: number | null;
      p95: number | null;
      p99: number | null;
    }[]
  >`
 SELECT count(*)::int requests,count(*) FILTER(WHERE t.status_code>=500)::int errors,avg(t.duration_ms) average,
 percentile_cont(.95) within group(order by t.duration_ms) p95,percentile_cont(.99) within group(order by t.duration_ms) p99
 FROM telemetry_events t JOIN projects p ON p.id=t.project_id AND p.workspace_id=t.workspace_id
 WHERE t.workspace_id=${workspaceId}::uuid AND p.archived_at IS NULL
 AND (${projectId ?? null}::uuid IS NULL OR t.project_id=${projectId ?? null}::uuid)
 AND (${environmentId ?? null}::uuid IS NULL OR t.environment_id=${environmentId ?? null}::uuid)
 AND t.timestamp BETWEEN ${since} AND ${now}`;
  const [
    projects,
    alerts,
    incidents,
    critical,
    observations,
    runs,
    notices,
    checks,
    rules,
    first,
    usage,
  ] = await Promise.all([
    db.project.count({ where: project }),
    db.alertRule.count({ where: { ...source, archivedAt: null, enabled: true, active: true } }),
    db.incident.count({ where: unresolved }),
    db.incident.count({ where: { ...unresolved, severity: 'CRITICAL' } }),
    db.healthCheckResult.groupBy({
      by: ['success'],
      where: { check: source, executedAt: { gte: since, lte: now }, NOT: { state: 'BLOCKED' } },
      _count: true,
    }),
    db.incidentInvestigation.findMany({
      where: { workspaceId, projectId, environmentId, project, createdAt: { gte: since } },
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        incidentId: true,
        createdAt: true,
        incident: { select: { title: true } },
      },
    }),
    db.notification.findMany({
      where: {
        recipientMemberId: req.workspaceContext!.memberId,
        userId: req.user!.id,
        createdAt: { gte: since },
      },
      select: { id: true, title: true, createdAt: true },
      take: 5,
      orderBy: { createdAt: 'desc' },
    }),
    db.healthCheck.count({ where: { ...source, archivedAt: null, enabled: true } }),
    db.alertRule.count({ where: { ...source, archivedAt: null, enabled: true } }),
    environmentId
      ? db.telemetryEvent.findFirst({
          where: { workspaceId, projectId, environmentId },
          select: { createdAt: true },
          orderBy: { timestamp: 'desc' },
        })
      : null,
    req.workspaceContext!.role === 'MEMBER' ? null : budget(workspaceId),
  ]);
  const samples = observations.reduce((n, o) => n + o._count, 0);
  const ms = performance.now() - start;
  res.set('Server-Timing', 'overview;dur=' + ms.toFixed(1));
  sendSuccess(res, {
    ...metrics,
    projects,
    environments,
    alerts,
    incidents,
    critical,
    checks,
    rules,
    received: !!first,
    usage,
    runs,
    notices,
    samples,
    uptime: samples ? (100 * (observations.find((o) => o.success)?._count ?? 0)) / samples : null,
  });
});
