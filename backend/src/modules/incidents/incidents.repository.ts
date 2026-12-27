import type { Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
import { AppError } from '../../utils/AppError';
import type { Filters } from './incidents.validation';

const include = {
  rule: {
    select: {
      id: true,
      name: true,
      enabled: true,
      archivedAt: true,
      environment: {
        select: {
          id: true,
          type: true,
          project: { select: { id: true, name: true, workspaceId: true } },
        },
      },
    },
  },
  assignee: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.IncidentInclude;
const missing = () => new AppError('Incident or filter not found', 404, 'INCIDENT_NOT_FOUND');
function scope(workspaceId: string, id: string) {
  return { id, rule: { environment: { project: { workspaceId } } } };
}
export async function detail(
  workspaceId: string,
  id: string,
  db: Prisma.TransactionClient = prisma,
) {
  const row = await db.incident.findFirst({
    where: scope(workspaceId, id),
    include: { ...include, trigger: { include: { evaluation: true } } },
  });
  if (!row) throw missing();
  return row;
}
type Page = { page: number; limit: number };
function bounds(q: Page) {
  return { take: q.limit, skip: (q.page - 1) * q.limit };
}

export async function list(workspaceId: string, q: Filters, summary: boolean) {
  const { projectId, environmentId, assigneeId, status, severity, source, from, to, page, limit } =
    q;
  const project = { workspaceId, id: projectId };
  const environment = { project, id: environmentId };
  if (projectId && !(await prisma.project.count({ where: project }))) throw missing();
  if (environmentId && !(await prisma.projectEnvironment.count({ where: environment })))
    throw missing();
  if (
    assigneeId &&
    !(await prisma.workspaceMember.count({ where: { workspaceId, id: assigneeId } }))
  )
    throw missing();
  const where = {
    rule: { environment },
    status,
    severity,
    assigneeId,
    source,
    detectedAt: { gte: from, lte: to },
  };
  if (summary) {
    const groups = await prisma.incident.groupBy({
      by: ['status', 'severity'],
      where,
      _count: true,
    });
    const totals = { OPEN: 0, ACKNOWLEDGED: 0, RESOLVED: 0, criticalActive: 0 };
    for (const g of groups) {
      totals[g.status] += g._count;
      if (g.status !== 'RESOLVED' && g.severity === 'CRITICAL') totals.criticalActive += g._count;
    }
    return totals;
  }
  const [items, total] = await prisma.$transaction([
    prisma.incident.findMany({
      where,
      include,
      ...bounds(q),
      orderBy: [{ detectedAt: 'desc' }, { id: 'desc' }],
    }),
    prisma.incident.count({ where }),
  ]);
  return { items, total, page, limit };
}
export type History = 'comments' | 'timeline' | 'events';
export async function history(workspaceId: string, id: string, kind: History, q: Page) {
  await detail(workspaceId, id);
  const where = {
    incidentId: id,
    incident: scope(workspaceId, id),
    ...(kind === 'events' ? { alertEventId: { not: null } } : {}),
  };
  if (kind === 'comments') {
    const [items, total] = await prisma.$transaction([
      prisma.incidentComment.findMany({
        where,
        ...bounds(q),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      prisma.incidentComment.count({ where }),
    ]);
    return { ...q, items, total };
  }
  const [items, total] = await prisma.$transaction([
    prisma.incidentEvent.findMany({
      where,
      ...bounds(q),
      orderBy: { sequence: 'desc' },
      include: { alertEvent: kind === 'events' ? { include: { evaluation: true } } : false },
    }),
    prisma.incidentEvent.count({ where }),
  ]);
  return { ...q, items, total };
}
