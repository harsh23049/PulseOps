import './setup';
import { randomUUID } from 'node:crypto';
import { prisma as db } from '../src/infrastructure/database/prisma';
import { assertConnectedToTestDatabase } from './dbGuard';
import { monitoringRepository } from '../src/modules/monitoring/monitoring.repository';
import { telemetryRepository } from '../src/modules/telemetry/telemetry.repository';
import { ruleConfig } from '../src/modules/alerts/alerts.validation';
import { evaluateDue } from '../src/modules/alerts/evaluation.service';
import { config } from '../src/modules/health-checks/checks.validation';
import { list } from '../src/modules/incidents/incidents.repository';

async function measure(name: string, task: (n: number) => Promise<unknown>) {
  const samples = [];
  for (let i = 0; i < 10; i++) {
    const t = performance.now();
    await task(i);
    if (i) samples.push(performance.now() - t);
  }
  console.log(name, samples.sort((a, b) => a - b)[4].toFixed(3), 'ms median');
}
async function main() {
  if (process.env.NODE_ENV !== 'test') throw Error('Requires test mode');
  await assertConnectedToTestDatabase(db);
  const workspaceId = randomUUID(),
    projectId = randomUUID(),
    environmentId = randomUUID();
  const now = new Date('2020-01-01T00:00:00Z');
  await db.workspace.create({
    data: {
      id: workspaceId,
      name: 'Benchmark',
      slug: workspaceId,
      projects: {
        create: {
          id: projectId,
          name: 'Benchmark',
          slug: projectId,
          environments: { create: { id: environmentId, type: 'PRODUCTION' } },
        },
      },
    },
  });
  try {
    const t = performance.now();
    for (let i = 0; i < 100; i++) {
      await telemetryRepository.createEventsBatch(
        Array.from({ length: 500 }, (_, n) => ({
          eventId: randomUUID(),
          workspaceId,
          projectId,
          environmentId,
          method: 'GET',
          route: '/item/' + (n % 20),
          statusCode: n % 10 ? 200 : 500,
          durationMs: n,
          timestamp: new Date(+now - (500 * i + n) * 1500),
        })),
      );
    }
    console.log('rows/s', Math.round(50000000 / (performance.now() - t)));
    const check = await db.healthCheck.create({
      data: {
        environmentId,
        ...config.parse({ name: 'Bench', url: 'https://example.org', enabled: false }),
      },
    });
    const rule = await db.alertRule.create({
      data: {
        environmentId,
        ...ruleConfig.parse({
          name: 'Bench',
          metric: 'P95_LATENCY',
          threshold: 1000,
          operator: 'GT',
          windowSeconds: 86400,
        }),
        nextEvaluationAt: now,
      },
    });
    await db.$executeRaw`INSERT INTO health_check_results(id,"checkId",version,"scheduledAt","executedAt",success,state,"notificationSuppressed","intervalSeconds",skipped,"expectedStatus",status,"latencyMs",transition)
 SELECT gen_random_uuid(),${check.id}::uuid,1,t,t,n%20<>0,CASE WHEN n%20=0 THEN 'DOWN' ELSE 'UP' END::"CheckState",false,60,0,200,CASE WHEN n%20=0 THEN 503 ELSE 200 END, n%200,CASE WHEN n%20=0 THEN 'BREACH' END::"AlertEventType" FROM generate_series(1,10000) n CROSS JOIN LATERAL (SELECT ${now}::timestamptz-n*interval '1 minute' t) a`;
    await db.$executeRaw`INSERT INTO incidents(id,"healthCheckId","healthTriggerId",title,source,severity,status,"detectedAt","updatedAt","resolvedAt","conditionActive") SELECT gen_random_uuid(),"checkId",id,'Outage','HEALTH_CHECK','WARNING','RESOLVED',"executedAt",now(),now(),false FROM health_check_results WHERE "checkId"=${check.id}::uuid AND transition IS NOT NULL`;
    await db.$executeRaw`ANALYZE telemetry_events`;
    await db.$executeRaw`ANALYZE health_check_results`;
    await db.$executeRaw`ANALYZE incidents`;
    const plan =
      await db.$queryRaw`EXPLAIN ANALYZE SELECT id FROM telemetry_events WHERE timestamp < ${now} ORDER BY timestamp,id LIMIT 250`;
    console.log(plan);
    await measure('overview', () =>
      monitoringRepository.getOverviewSummary(environmentId, new Date(+now - 86400000), now),
    );
    await measure('evaluate', (i) => {
      const due = new Date(+now + i * 60000);
      return evaluateDue({ ...rule, nextEvaluationAt: due }, due);
    });
    await measure('history', () =>
      db.healthCheckResult.findMany({
        where: { checkId: check.id },
        orderBy: [{ executedAt: 'desc' }, { id: 'desc' }],
        take: 20,
      }),
    );
    await measure('incidents', () => list(workspaceId, { limit: 20, page: 1 }, false));
    await measure(
      'retention',
      () =>
        db.$executeRaw`DELETE FROM telemetry_events WHERE id IN (SELECT id FROM telemetry_events WHERE timestamp < ${now} AND environment_id=${environmentId}::uuid ORDER BY timestamp,id LIMIT 250 FOR UPDATE SKIP LOCKED)`,
    );
  } finally {
    await db.incident.deleteMany({ where: { healthCheck: { environmentId } } });
    await db.healthCheckResult.deleteMany({ where: { check: { environmentId } } });
    await db.healthCheck.deleteMany({ where: { environmentId } });
    await db.telemetryEvent.deleteMany({ where: { environmentId } });
    await db.projectEnvironment.deleteMany({ where: { id: environmentId } });
    await db.project.deleteMany({ where: { id: projectId } });
    await db.workspace.deleteMany({ where: { id: workspaceId } });
  }
}
void main().finally(() => db.$disconnect());
