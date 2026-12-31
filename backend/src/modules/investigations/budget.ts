import type { Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
// Maximum admissible FastAPI input plus output. Keep uncertain calls fully charged.
export const reservation = 32000 + 4096;
export async function budget(workspaceId: string, tx: Prisma.TransactionClient = prisma) {
  const since = new Date(Date.now() - 86400000);
  const cfg = await tx.investigationSettings.findUnique({ where: { workspaceId } });
  const attempts = await tx.investigationExecution.count({
    where: { investigation: { workspaceId }, startedAt: { gte: since } },
  });
  const rows = await tx.investigationExecution.findMany({
    where: { investigation: { workspaceId }, dispatchedAt: { gte: since } },
    select: { reserved: true, totalTokens: true, inputTokens: true, outputTokens: true },
  });
  return {
    attempts,
    dispatches: rows.length,
    reported: rows.filter((r) => r.totalTokens !== null).length,
    charged: rows.reduce((n, r) => n + (r.totalTokens ?? r.reserved), 0),
    input: rows.reduce((n, r) => n + (r.inputTokens ?? 0), 0),
    output: rows.reduce((n, r) => n + (r.outputTokens ?? 0), 0),
    limit: cfg?.dailyTokens ?? 500000,
    reservation,
  };
}
