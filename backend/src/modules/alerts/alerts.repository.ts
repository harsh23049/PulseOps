import { prisma } from '../../infrastructure/database/prisma';
import type { z } from 'zod';
import type { ruleConfig, listQuery, evaluationQuery, eventQuery } from './alerts.validation';
import { AppError } from '../../utils/AppError';

function paginate({ page, limit }: { page: number; limit: number }) {
  return { take: limit, skip: (page - 1) * limit };
}

export const alertsRepository = {
  async create(environmentId: string, config: z.infer<typeof ruleConfig>) {
    return prisma.$transaction(async (tx) => {
      // Serialize cap checks even when the environment has no rules yet.
      await tx.$queryRaw`SELECT id FROM project_environments WHERE id=${environmentId}::uuid FOR UPDATE`;
      if ((await tx.alertRule.count({ where: { environmentId, archivedAt: null } })) >= 50)
        throw new AppError('Environment limit of 50 alert rules reached', 409, 'ALERT_LIMIT');
      return tx.alertRule.create({
        data: {
          ...config,
          environmentId,
          nextEvaluationAt: config.enabled
            ? new Date(Date.now() + config.frequencySeconds * 1000)
            : null,
        },
      });
    });
  },
  async list(environmentId: string, q: z.infer<typeof listQuery>) {
    const { page, limit, ...filters } = q;
    const where = { environmentId, archivedAt: null, ...filters };
    const [items, total] = await prisma.$transaction([
      prisma.alertRule.findMany({
        where,
        ...paginate(q),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      prisma.alertRule.count({ where }),
    ]);
    return { page, limit, items, total };
  },
  async evaluations(ruleId: string, q: z.infer<typeof evaluationQuery>) {
    const where = { ruleId, outcome: q.outcome };
    const [items, total] = await prisma.$transaction([
      prisma.alertEvaluation.findMany({
        where,
        ...paginate(q),
        orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
      }),
      prisma.alertEvaluation.count({ where }),
    ]);
    return { items, total, page: q.page, limit: q.limit };
  },
  async events(ruleId: string, q: z.infer<typeof eventQuery>) {
    const where = { ruleId, type: q.type };
    const [items, total] = await prisma.$transaction([
      prisma.alertEvent.findMany({
        where,
        ...paginate(q),
        include: { evaluation: true, timelineEntry: { select: { incidentId: true } } },
        orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
      }),
      prisma.alertEvent.count({ where }),
    ]);
    return { items, total, page: q.page, limit: q.limit };
  },
};
