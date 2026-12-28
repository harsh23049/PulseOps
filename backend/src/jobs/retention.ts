import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../infrastructure/database/prisma';

// Each pass deletes at most one bounded page per history, in one transaction.
export async function retain(
  now: Date,
  dryRun: boolean,
  limit = env.RETENTION_BATCH_SIZE,
  scope?: string,
) {
  const cutoff = (days: number) => new Date(+now - days * 86400000);
  const sql = Prisma.sql;
  const summary = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(48051)`;
    async function batch(table: Prisma.Sql, time: Prisma.Sql, condition: Prisma.Sql) {
      const ids = await tx.$queryRaw<
        { id: string }[]
      >(sql`SELECT h.id FROM ${table} h WHERE ${condition}
 ORDER BY ${time},h.id LIMIT ${limit} FOR UPDATE OF h SKIP LOCKED`);
      if (dryRun || !ids.length) return ids.length;
      return tx.$executeRaw(
        sql`DELETE FROM ${table} WHERE id IN (${Prisma.join(ids.map((r) => sql`${r.id}::uuid`))})`,
      );
    }
    const telemetry = await batch(
      sql`telemetry_events`,
      sql`h.timestamp`,
      sql`h.timestamp < ${cutoff(env.TELEMETRY_RETENTION_DAYS)}
 ${scope ? sql`AND h.environment_id=${scope}::uuid` : Prisma.empty}`,
    );
    const evaluations = await batch(
      sql`alert_evaluations`,
      sql`h."scheduledAt"`,
      sql`h."scheduledAt" < ${cutoff(env.EVALUATION_RETENTION_DAYS)} AND NOT h.active
 AND EXISTS(SELECT FROM alert_rules r WHERE r.id=h."ruleId" AND NOT r.active ${scope ? sql`AND r.environment_id=${scope}::uuid` : Prisma.empty})
 AND NOT EXISTS(SELECT FROM alert_events e WHERE e."evaluationId"=h.id)`,
    );
    const observations = await batch(
      sql`health_check_results`,
      sql`h."executedAt"`,
      sql`h."executedAt" < ${cutoff(env.OBSERVATION_RETENTION_DAYS)}
 AND h.transition IS NULL AND h.state <> 'DOWN'
 AND EXISTS(SELECT FROM health_checks c WHERE c.id=h."checkId" AND NOT c.active ${scope ? sql`AND c."environmentId"=${scope}::uuid` : Prisma.empty})
 AND NOT EXISTS(SELECT FROM incidents i WHERE i."healthTriggerId"=h.id)
 AND NOT EXISTS(SELECT FROM incident_events e WHERE e."resultId"=h.id)`,
    );
    return { telemetry, evaluations, observations };
  });
  console.info({ event: 'retention.batch', dryRun, ...summary });
  return summary;
}
