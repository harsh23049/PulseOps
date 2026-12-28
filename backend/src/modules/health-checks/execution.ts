import { randomUUID } from 'node:crypto';
import type { AlertEventType, HealthCheck, CheckState } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../infrastructure/database/prisma';
import { recordCheck } from '../incidents/detection';
import { deliverIncidents } from '../notifications/notifications.service';
import type { Observation } from './probe';

export const live = {
  archivedAt: null,
  enabled: true,
  environment: { project: { archivedAt: null, workspace: { archivedAt: null } } },
};
export async function claim(
  cutoff: Date,
  clock = () => new Date(),
  target?: { id: string; version: number; due: number },
) {
  return prisma.$transaction(async (tx) => {
    // Serialize admission only. Database leases count across scheduler processes.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(48040)`;
    const now = clock();
    const leases = await tx.healthCheck.findMany({
      where: { leaseUntil: { gt: now } },
      select: { environment: { select: { project: { select: { workspaceId: true } } } } },
      take: env.CHECK_CONCURRENCY,
    });
    if (leases.length >= env.CHECK_CONCURRENCY) return null;
    const tenants = leases.map((l) => l.environment.project.workspaceId);
    const full = tenants.filter(
      (t) => tenants.filter((x) => x === t).length >= env.CHECK_TENANT_CONCURRENCY,
    );
    const check = await tx.healthCheck.findFirst({
      where: {
        ...live,
        environment: { project: { ...live.environment.project, workspaceId: { notIn: full } } },
        id: target?.id,
        version: target?.version,
        nextCheckAt: { lte: cutoff, equals: target ? new Date(target.due) : undefined },
        OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
      },
      orderBy: [{ nextCheckAt: 'asc' }, { id: 'asc' }],
    });
    if (!check?.nextCheckAt) return null;
    const leaseId = randomUUID();
    const interval = check.intervalSeconds * 1000;
    const skipped = Math.floor((now.getTime() - check.nextCheckAt.getTime()) / interval);
    const scheduledAt = new Date(check.nextCheckAt.getTime() + skipped * interval);
    const updated = await tx.healthCheck.updateMany({
      where: {
        id: check.id,
        version: check.version,
        nextCheckAt: check.nextCheckAt,
        leaseId: check.leaseId,
      },
      data: { leaseId, leaseUntil: new Date(now.getTime() + check.timeoutMs + 10000) },
    });
    return updated.count ? { check, scheduledAt, leaseId, skipped } : null;
  });
}
export type Claim = NonNullable<Awaited<ReturnType<typeof claim>>>;
export function transition(c: HealthCheck, o: Observation) {
  let active = c.active,
    failures = 0,
    successes = 0;
  let state: CheckState;
  let event: AlertEventType | null = null;
  if (o.failure === 'POLICY') state = 'BLOCKED';
  else if (o.failure) {
    failures = Math.min(c.failureCount, c.failures + 1);
    if (!active && failures === c.failureCount) {
      active = true;
      event = 'BREACH';
    }
    state = active ? 'DOWN' : 'DEGRADED';
  } else {
    successes = Math.min(c.recoveryCount, c.successes + 1);
    if (active && successes === c.recoveryCount) {
      active = false;
      event = 'RECOVERY';
    }
    state = active ? 'DOWN' : 'UP';
  }
  return { active, state, failures, successes, event };
}
export async function finish(
  job: Claim,
  observation: Observation,
  executedAt: Date,
  now = new Date(),
) {
  const { check: c, scheduledAt, leaseId, skipped } = job;
  const { event, ...state } = transition(c, observation);
  const suppressed = event === 'BREACH' && c.notifyAfter !== null && executedAt < c.notifyAfter;
  const ids = await prisma.$transaction(async (tx) => {
    const changed = await tx.healthCheck.updateMany({
      where: {
        ...live,
        id: c.id,
        version: c.version,
        leaseId,
        leaseUntil: { gt: now },
        nextCheckAt: c.nextCheckAt,
      },
      data: {
        ...state,
        leaseId: null,
        leaseUntil: null,
        lastCheckedAt: executedAt,
        nextCheckAt: new Date(scheduledAt.getTime() + c.intervalSeconds * 1000),
        notifyAfter:
          event === 'BREACH' && !suppressed
            ? new Date(executedAt.getTime() + c.cooldownSeconds * 1000)
            : c.notifyAfter,
      },
    });
    if (!changed.count) return null;
    const result = await tx.healthCheckResult.create({
      data: {
        ...observation,
        checkId: c.id,
        scheduledAt,
        executedAt,
        skipped,
        version: c.version,
        intervalSeconds: c.intervalSeconds,
        expectedStatus: c.expectedStatus,
        success: !observation.failure,
        state: state.state,
        transition: event,
        notificationSuppressed: suppressed,
      },
    });
    return event ? recordCheck(tx, c, result) : [];
  });
  if (ids) await deliverIncidents(ids);
  return ids !== null;
}
