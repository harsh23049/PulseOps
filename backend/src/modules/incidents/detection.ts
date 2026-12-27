import {
  Prisma,
  type HealthCheck,
  type HealthCheckResult,
  type AlertEvent,
  type AlertRule,
} from '@prisma/client';
import { notificationsRepository } from '../notifications/notifications.repository';

// Caller owns the rule lock. The unique timeline link is the processing receipt.
export async function recordTransition(
  tx: Prisma.TransactionClient,
  rule: AlertRule,
  event: AlertEvent,
  silent = false,
) {
  if (event.ruleId !== rule.id) throw Error('Mismatched rule');
  if (await tx.incidentEvent.findUnique({ where: { alertEventId: event.id } })) return [];
  return applyTransition(
    tx,
    rule,
    event.type === 'RECOVERY',
    event.scheduledAt,
    event.severity,
    event.notificationSuppressed,
    { ruleId: rule.id, triggerId: event.id, source: 'ALERT_RULE' },
    { alertEventId: event.id },
    { evaluationId: event.evaluationId },
    silent,
  );
}

export async function recordCheck(
  tx: Prisma.TransactionClient,
  check: HealthCheck,
  result: HealthCheckResult,
) {
  if (!result.transition || result.checkId !== check.id) throw Error('Invalid check transition');
  return applyTransition(
    tx,
    check,
    result.transition === 'RECOVERY',
    result.executedAt,
    check.severity,
    result.notificationSuppressed,
    { healthCheckId: check.id, healthTriggerId: result.id, source: 'HEALTH_CHECK' },
    { resultId: result.id },
    {
      status: result.status,
      failure: result.failure,
      latencyMs: result.latencyMs,
      scheduledAt: result.scheduledAt.toISOString(),
    },
    false,
  );
}

async function applyTransition(
  tx: Prisma.TransactionClient,
  rule: AlertRule | HealthCheck,
  recovery: boolean,
  at: Date,
  severity: HealthCheck['severity'],
  suppressed: boolean,
  source:
    | { source: 'HEALTH_CHECK'; healthCheckId: string; healthTriggerId: string }
    | { source: 'ALERT_RULE'; ruleId: string; triggerId: string },
  link: { alertEventId: string } | { resultId: string },
  evidence: Prisma.InputJsonObject,
  silent: boolean,
) {
  const column =
    source.source === 'ALERT_RULE' ? Prisma.sql`"ruleId"` : Prisma.sql`"healthCheckId"`;
  const [current] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM incidents WHERE ${column}=${rule.id}::uuid AND (CASE WHEN ${recovery} THEN "conditionActive" ELSE status <> 'RESOLVED' END) ORDER BY "detectedAt" DESC LIMIT 1 FOR UPDATE`;
  if (!current && recovery) return [];
  const incident = current
    ? await tx.incident.update({
        where: { id: current.id },
        data: {
          conditionActive: !recovery,
          recoveredAt: recovery ? at : null,
          version: { increment: 1 },
        },
      })
    : await tx.incident.create({
        data: {
          ...source,
          title: rule.name,
          description: rule.description,
          severity,
          detectedAt: at,
          timeline: {
            create: { type: 'CREATED', metadata: { ...source, reconciled: silent } },
          },
        },
      });
  const entry = await tx.incidentEvent.create({
    data: {
      incidentId: incident.id,
      ...link,
      type: recovery ? 'RECOVERY' : current ? 'REBREACH' : 'BREACH',
      metadata: {
        ...evidence,
        ...(source.source === 'HEALTH_CHECK'
          ? { executedAt: at.toISOString() }
          : { scheduledAt: at.toISOString() }),
        notificationSuppressed: suppressed,
        reconciled: silent,
      },
    },
  });
  if (silent || (!recovery && suppressed)) return [];
  const env = await tx.projectEnvironment.findUniqueOrThrow({
    where: { id: rule.environmentId },
    select: { project: { select: { workspaceId: true } } },
  });
  return notificationsRepository.incident(tx, env.project.workspaceId, entry);
}
