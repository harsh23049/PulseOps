import type { AlertEvent, AlertRule, Prisma } from '@prisma/client';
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
  const recovery = event.type === 'RECOVERY';
  const [current] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM incidents WHERE "ruleId"=${rule.id}::uuid AND (CASE WHEN ${recovery} THEN "conditionActive" ELSE status <> 'RESOLVED' END) ORDER BY "detectedAt" DESC LIMIT 1 FOR UPDATE`;
  if (!current && recovery) return [];
  const incident = current
    ? await tx.incident.update({
        where: { id: current.id },
        data: {
          conditionActive: !recovery,
          recoveredAt: recovery ? event.scheduledAt : null,
          version: { increment: 1 },
        },
      })
    : await tx.incident.create({
        data: {
          ruleId: rule.id,
          triggerId: event.id,
          title: rule.name,
          description: rule.description,
          severity: event.severity,
          detectedAt: event.scheduledAt,
          timeline: {
            create: { type: 'CREATED', metadata: { ruleId: rule.id, reconciled: silent } },
          },
        },
      });
  const entry = await tx.incidentEvent.create({
    data: {
      incidentId: incident.id,
      alertEventId: event.id,
      type: recovery ? 'RECOVERY' : current ? 'REBREACH' : 'BREACH',
      metadata: {
        evaluationId: event.evaluationId,
        scheduledAt: event.scheduledAt.toISOString(),
        notificationSuppressed: event.notificationSuppressed,
        reconciled: silent,
      },
    },
  });
  if (silent || (!recovery && event.notificationSuppressed)) return [];
  const env = await tx.projectEnvironment.findUniqueOrThrow({
    where: { id: rule.environmentId },
    select: { project: { select: { workspaceId: true } } },
  });
  return notificationsRepository.incident(tx, env.project.workspaceId, entry);
}
