import { prisma } from '../../infrastructure/database/prisma';
import { AppError } from '../../utils/AppError';
import { monitoringRepository } from '../monitoring/monitoring.repository';
import { configFromRule, patchConfig, ruleConfig, scopeSchema, ruleId } from './alerts.validation';

export async function authorizeEnvironment(params: unknown) {
  const scope = scopeSchema.parse(params);
  const environment = await monitoringRepository.findAuthorizedEnvironment(scope);
  if (!environment) throw new AppError('Environment not found', 404, 'ENVIRONMENT_NOT_FOUND');
  return environment.id;
}
type RuleParams = Record<string, unknown>;
export async function getRule(params: RuleParams) {
  const environmentId = await authorizeEnvironment(params);
  const rule = await prisma.alertRule.findFirst({
    where: { id: ruleId.parse(params.alertId), environmentId, archivedAt: null },
  });
  if (!rule) throw new AppError('Alert rule not found', 404, 'ALERT_NOT_FOUND');
  return rule;
}

export async function changeRule(params: RuleParams, input: unknown, archive = false) {
  const rule = await getRule(params);
  const { version, ...changes } = patchConfig.parse(
    archive ? { version: rule.version, enabled: false } : input,
  );
  const conflict = new AppError('Rule changed. Refresh and retry.', 409, 'ALERT_VERSION_CONFLICT');
  if (version !== rule.version) throw conflict;
  const config = ruleConfig.parse({ ...configFromRule.parse(rule), ...changes });
  // Config changes invalidate scheduled work and start a fresh detection sequence.
  return prisma.$transaction(async (tx) => {
    const updated = await tx.alertRule.updateManyAndReturn({
      where: { id: rule.id, environmentId: rule.environmentId, version, archivedAt: null },
      data: {
        ...config,
        version: { increment: 1 },
        state: 'NORMAL',
        active: false,
        breaches: 0,
        recoveries: 0,
        lastEvaluatedAt: null,
        lastValue: null,
        notifyAfter: null,
        nextEvaluationAt: config.enabled
          ? new Date(Date.now() + config.frequencySeconds * 1000)
          : null,
        archivedAt: archive ? new Date() : null,
      },
    });
    if (!updated[0]) throw conflict;
    const affected = await tx.incident.updateManyAndReturn({
      where: { ruleId: rule.id, OR: [{ status: { not: 'RESOLVED' } }, { conditionActive: true }] },
      data: { conditionActive: false, version: { increment: 1 } },
    });
    await tx.incidentEvent.createMany({
      data: affected.map((i) => ({
        incidentId: i.id,
        type: archive ? 'RULE_ARCHIVED' : config.enabled ? 'RULE_CHANGED' : 'RULE_DISABLED',
        metadata: { version: version + 1 },
      })),
    });
    return updated[0];
  });
}
