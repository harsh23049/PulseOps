import { recordTransition } from '../incidents/detection';
import { deliverIncidents } from '../notifications/notifications.service';
import type {
  AlertRule,
  AlertMetric,
  AlertOperator,
  AlertEventType,
  AlertOutcome,
  AlertState,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
import { monitoringRepository } from '../monitoring/monitoring.repository';

type Summary = Awaited<ReturnType<typeof monitoringRepository.getOverviewSummary>>;
export function measure(metric: AlertMetric, s: Summary) {
  if (!s.totalRequests) return null;
  return {
    REQUEST_COUNT: s.totalRequests,
    ERROR_COUNT: s.failedRequests,
    ERROR_RATE: s.errorRate,
    AVG_LATENCY: s.avgLatencyMs,
    P95_LATENCY: s.p95LatencyMs,
    P99_LATENCY: s.p99LatencyMs,
  }[metric];
}
export function compare(value: number, op: AlertOperator, threshold: number) {
  return {
    GT: value > threshold,
    GTE: value >= threshold,
    LT: value < threshold,
    LTE: value <= threshold,
  }[op];
}
export function transition(rule: AlertRule, outcome: AlertOutcome) {
  let active = rule.active;
  let breaches = 0,
    recoveries = 0;
  let state: AlertState;
  let event: AlertEventType | null = null;
  if (outcome === 'INSUFFICIENT_DATA') state = 'INSUFFICIENT_DATA';
  else if (outcome === 'BREACH') {
    breaches = Math.min(rule.breaches + 1, rule.breachCount);
    if (!active && breaches >= rule.breachCount) {
      active = true;
      event = 'BREACH';
    }
    state = active ? 'FIRING' : 'PENDING';
  } else {
    if (active) {
      recoveries = Math.min(rule.recoveries + 1, rule.recoveryCount);
      if (recoveries >= rule.recoveryCount) {
        active = false;
        event = 'RECOVERY';
        recoveries = 0;
      }
    }
    state = active ? 'FIRING' : 'NORMAL';
  }
  return { active, breaches, recoveries, state, event };
}
const eligible = {
  enabled: true,
  archivedAt: null,
  environment: { project: { archivedAt: null, workspace: { archivedAt: null } } },
} satisfies Prisma.AlertRuleWhereInput;
export type DueCursor = { id: string; due: Date; cutoff: Date };
export function discoverDue(now: Date, limit: number, cursor?: DueCursor) {
  // Seek through each fixed sweep so a page of failing rules cannot starve later rows.
  const after = cursor
    ? {
        OR: [
          { nextEvaluationAt: { gt: cursor.due } },
          { nextEvaluationAt: cursor.due, id: { gt: cursor.id } },
        ],
      }
    : {};
  return prisma.alertRule.findMany({
    where: { ...eligible, ...after, nextEvaluationAt: { lte: cursor?.cutoff ?? now } },
    take: limit,
    select: { id: true, version: true, nextEvaluationAt: true },
    orderBy: [{ nextEvaluationAt: 'asc' }, { id: 'asc' }],
  });
}
type Claim = Awaited<ReturnType<typeof discoverDue>>[number];

// Durable handoff for future consumers. Re-read by event ID after commit.
export function readAlertEvent(id: string) {
  return prisma.alertEvent.findUnique({
    where: { id },
    include: { evaluation: true, rule: { select: { environmentId: true } } },
  });
}

export async function evaluateDue(claim: Claim, now: Date) {
  const due = claim.nextEvaluationAt;
  if (!due || due > now) return null;
  let ids: string[] = [];
  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '12s'`;
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM alert_rules WHERE id=${claim.id}::uuid
 AND version=${claim.version} AND "nextEvaluationAt"=${due} FOR UPDATE SKIP LOCKED`;
      if (!rows.length) return null;
      const rule = await tx.alertRule.findFirst({ where: { ...eligible, id: claim.id } });
      if (!rule) return null;
      const period = rule.frequencySeconds * 1000;
      // Coalesce missed slots to the most recent aligned instant.
      const scheduledAt = new Date(
        due.getTime() + Math.floor((now.getTime() - due.getTime()) / period) * period,
      );
      const windowStart = new Date(scheduledAt.getTime() - rule.windowSeconds * 1000);
      const summary = await monitoringRepository.getOverviewSummary(
        rule.environmentId,
        windowStart,
        scheduledAt,
        tx,
      );
      const samples = summary.totalRequests;
      const value = measure(rule.metric, summary);
      const outcome: AlertOutcome =
        value === null || samples < rule.minSamples
          ? 'INSUFFICIENT_DATA'
          : compare(value, rule.operator, rule.threshold)
            ? 'BREACH'
            : 'HEALTHY';
      const { event, ...state } = transition(rule, outcome);
      const { id: ruleId, version, metric, threshold, operator } = rule;
      const evaluation = await tx.alertEvaluation.create({
        data: {
          ruleId,
          version,
          metric,
          threshold,
          operator,
          scheduledAt,
          windowStart,
          samples,
          value,
          outcome,
          state: state.state,
          active: state.active,
        },
      });
      let notifyAfter = rule.notifyAfter;
      // Reconcile at most one unlinked, still-firing pre-upgrade breach.
      if (rule.active && state.active && outcome === 'BREACH') {
        const previous = await tx.alertEvent.findFirst({
          where: { ruleId, evaluation: { version } },
          orderBy: { scheduledAt: 'desc' },
          include: { timelineEntry: { select: { id: true } } },
        });
        if (previous?.type === 'BREACH' && !previous.timelineEntry)
          await recordTransition(tx, rule, previous, true);
      }
      if (event) {
        const notificationSuppressed =
          event === 'BREACH' && notifyAfter !== null && scheduledAt < notifyAfter;
        if (event === 'BREACH' && !notificationSuppressed)
          notifyAfter = new Date(scheduledAt.getTime() + rule.cooldownSeconds * 1000);
        const transitionEvent = await tx.alertEvent.create({
          data: {
            ruleId,
            evaluationId: evaluation.id,
            type: event,
            severity: rule.severity,
            scheduledAt,
            notificationSuppressed,
          },
        });
        ids = await recordTransition(tx, rule, transitionEvent);
      }
      await tx.alertRule.update({
        where: { id: ruleId },
        data: {
          ...state,
          notifyAfter,
          lastValue: value,
          lastEvaluatedAt: scheduledAt,
          nextEvaluationAt: new Date(scheduledAt.getTime() + period),
        },
      });
      return evaluation;
    },
    { timeout: 15000 },
  );
  await deliverIncidents(ids);
  return result;
}
