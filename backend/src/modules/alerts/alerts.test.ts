import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { AlertMetric, type AlertRule } from '@prisma/client';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { prisma as db } from '../../infrastructure/database/prisma';
import { createApp } from '../../app';
import { generateAccessToken } from '../auth/auth.crypto';
import { monitoringRepository } from '../monitoring/monitoring.repository';
import { AlertScheduler } from '../../jobs/alerts.scheduler';
import { compare, discoverDue, evaluateDue, readAlertEvent } from './evaluation.service';
import { ruleConfig } from './alerts.validation';

const app = createApp();
const ids = Array.from({ length: 4 }, () => crypto.randomUUID());
const [owner, admin, member, outsider] = ids.map((id) => 'Bearer ' + generateAccessToken(id));
const workspaceId = crypto.randomUUID(),
  projectId = crypto.randomUUID(),
  environmentId = crypto.randomUUID();
const other = crypto.randomUUID(),
  otherEnv = crypto.randomUUID(),
  otherProject = crypto.randomUUID();
const base = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/alerts`;
const now = new Date('2025-01-01T00:00:00Z');
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
const input = {
  name: 'Server failures',
  metric: 'ERROR_RATE',
  threshold: 50,
  operator: 'GTE',
  frequencySeconds: 5,
  windowSeconds: 5,
};
const config = ruleConfig.parse(input);
async function create(overrides: Partial<AlertRule> = {}) {
  return db.alertRule.create({
    data: { environmentId, ...config, nextEvaluationAt: now, ...overrides },
  });
}
function sample(seconds: number, statusCode = 200, durationMs = 10) {
  return db.telemetryEvent.create({
    data: {
      workspaceId,
      projectId,
      environmentId,
      eventId: crypto.randomUUID(),
      method: 'GET',
      route: '/check',
      statusCode,
      durationMs,
      timestamp: at(seconds),
    },
  });
}
beforeAll(async () => {
  await assertConnectedToTestDatabase(db);
  await db.user.createMany({
    data: ids.map((id) => ({ id, name: 'Alert test', email: id + '@alert-test.local' })),
  });
  await db.workspace.createMany({
    data: [workspaceId, other].map((id) => ({ id, name: 'Alerts', slug: id })),
  });
  await db.workspaceMember.createMany({
    data: ids.map((userId, i) => ({
      userId,
      workspaceId: i === 3 ? other : workspaceId,
      role: i === 2 ? ('MEMBER' as const) : i === 1 ? ('ADMIN' as const) : ('OWNER' as const),
    })),
  });
  await db.project.createMany({
    data: [projectId, otherProject].map((id) => ({ id, workspaceId, name: 'Test', slug: id })),
  });
  await db.projectEnvironment.createMany({
    data: [
      { id: environmentId, projectId, type: 'PRODUCTION' },
      { id: otherEnv, projectId, type: 'STAGING' },
    ],
  });
});
beforeEach(async () => {
  await db.alertRule.deleteMany({ where: { environmentId } });
  await db.telemetryEvent.deleteMany({ where: { environmentId } });
});
afterAll(async () => {
  await assertConnectedToTestDatabase(db);
  await db.projectEnvironment.deleteMany({ where: { projectId } });
  await db.project.deleteMany({ where: { workspaceId } });
  await db.workspace.deleteMany({ where: { id: { in: [workspaceId, other] } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});
it.each(Object.values(AlertMetric))(
  'computes %s at inclusive boundaries and ignores outside samples',
  async (metric) => {
    await Promise.all([
      sample(-5, 200, 10),
      sample(0, 500, 110),
      sample(-5.001, 500, 999),
      sample(0.001, 500, 999),
    ]);
    const expected = {
      ERROR_RATE: 50,
      ERROR_COUNT: 1,
      REQUEST_COUNT: 2,
      P95_LATENCY: 105,
      P99_LATENCY: 109,
      AVG_LATENCY: 60,
    };
    const rule = await create({ metric, threshold: expected[metric] });
    expect(await evaluateDue(rule, now)).toMatchObject({
      value: expected[metric],
      samples: 2,
      outcome: 'BREACH',
    });
  },
);
it('distinguishes equality from strict comparison', () => {
  expect((['GT', 'GTE', 'LT', 'LTE'] as const).map((op) => compare(10, op, 10))).toEqual([
    false,
    true,
    false,
    true,
  ]);
});
it('distinguishes missing, below-minimum and valid zero errors', async () => {
  const rule = await create({ metric: 'ERROR_COUNT', minSamples: 2 });
  expect(await evaluateDue(rule, now)).toMatchObject({ value: null, state: 'INSUFFICIENT_DATA' });
  await sample(4);
  expect(await evaluateDue({ ...rule, nextEvaluationAt: at(5) }, at(5))).toMatchObject({
    value: 0,
    state: 'INSUFFICIENT_DATA',
  });
  await sample(7);
  await sample(8);
  expect(await evaluateDue({ ...rule, nextEvaluationAt: at(10) }, at(10))).toMatchObject({
    value: 0,
    state: 'NORMAL',
  });
});
it('requires consecutive results, survives gaps, recovers and re-fires during cooldown', async () => {
  const rule = await create({ breachCount: 2, recoveryCount: 2, cooldownSeconds: 60 });
  const codes = [200, 500, 500, 500, 200, null, 200, 200, 500, 500];
  const expected = [
    'NORMAL',
    'PENDING',
    'FIRING',
    'FIRING',
    'FIRING',
    'INSUFFICIENT_DATA',
    'FIRING',
    'NORMAL',
    'PENDING',
    'FIRING',
  ];
  for (const [i, code] of codes.entries()) {
    const t = at(i * 5);
    if (code) await sample(i * 5 - 1, code);
    const result = await evaluateDue({ ...rule, nextEvaluationAt: t }, t);
    expect(result?.state).toBe(expected[i]);
    if (!code) expect(result?.active).toBe(true);
  }
  const events = await db.alertEvent.findMany({
    where: { ruleId: rule.id },
    orderBy: { scheduledAt: 'asc' },
  });
  expect(events.map((e) => [e.type, e.notificationSuppressed])).toEqual([
    ['BREACH', false],
    ['RECOVERY', false],
    ['BREACH', true],
  ]);
  expect((await readAlertEvent(events[0].id))?.evaluation.value).toBe(100);
});
it('claims a scheduled evaluation only once across workers', async () => {
  const rule = await create();
  await sample(0, 500);
  const results = await Promise.all([
    evaluateDue(rule, now),
    evaluateDue(rule, now),
    evaluateDue(rule, now),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await evaluateDue(rule, now)).toBeNull();
  expect(await db.alertEvent.count({ where: { ruleId: rule.id } })).toBe(1);
  expect(await db.alertEvaluation.count({ where: { ruleId: rule.id } })).toBe(1);
});
it('coalesces downtime and schedules the next aligned slot after restart', async () => {
  const rule = await create();
  const scheduler = new AlertScheduler(async (t, n) =>
    (await discoverDue(t, n)).filter((c) => c.id === rule.id),
  );
  await scheduler.tick(at(17));
  await scheduler.stop();
  expect(await db.alertRule.findUnique({ where: { id: rule.id } })).toMatchObject({
    lastEvaluatedAt: at(15),
    nextEvaluationAt: at(20),
  });
});
it('shares overlapping ticks and isolates individual evaluation failures', async () => {
  const a = await create(),
    b = await create();
  const run = vi.fn(async (r: Pick<AlertRule, 'id' | 'version' | 'nextEvaluationAt'>) => {
    if (r.id === a.id) throw Error('test');
    return evaluateDue(r, now);
  });
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const scheduler = new AlertScheduler(async () => [a, b], run);
    await Promise.all([scheduler.tick(now), scheduler.tick(now)]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith({
      event: 'alert.evaluation_failed',
      ruleId: a.id,
      version: 1,
    });
    expect(await db.alertEvaluation.count({ where: { ruleId: b.id } })).toBe(1);
  } finally {
    log.mockRestore();
  }
});
it('holds a rule lock while an edit waits, then invalidates obsolete work', async () => {
  const r = await create();
  await sample(0, 500);
  const original = monitoringRepository.getOverviewSummary;
  let release!: () => void, entered!: () => void;
  const pause = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const spy = vi
    .spyOn(monitoringRepository, 'getOverviewSummary')
    .mockImplementationOnce(async (...args) => {
      entered();
      await pause;
      return original(...args);
    });
  try {
    const running = evaluateDue(r, now);
    await ready;
    const update = request(app)
      .patch(base + '/' + r.id)
      .set('Authorization', admin)
      .send({ version: 1, threshold: 75 })
      .expect(200)
      .then((res) => res.body.data);
    expect(await evaluateDue(r, now)).toBeNull();
    release();
    await running;
    expect(await update).toMatchObject({
      version: 2,
      threshold: 75,
      active: false,
      lastValue: null,
    });
    expect(await evaluateDue(r, at(50))).toBeNull();
  } finally {
    release();
    spy.mockRestore();
  }
});
it('enforces RBAC, parent relationships, paging and history isolation', async () => {
  const result = await request(app).post(base).set('Authorization', admin).send(input).expect(201);
  const rule = result.body.data;
  const url = base + '/' + rule.id;
  await request(app).get(base).expect(401);
  await request(app).post(base).set('Authorization', member).send(input).expect(403);
  await request(app)
    .patch(url)
    .set('Authorization', member)
    .send({ version: 1, enabled: false })
    .expect(403);
  await request(app).delete(url).set('Authorization', member).expect(403);
  await request(app)
    .get(base + '?limit=51')
    .set('Authorization', member)
    .expect(400);
  await request(app)
    .get(base + '?enabled=true&limit=1')
    .set('Authorization', member)
    .expect(200);
  for (const path of [url, url + '/events', url + '/evaluations']) {
    await request(app).get(path).set('Authorization', member).expect(200);
    await request(app).get(path).set('Authorization', outsider).expect(403);
    await request(app)
      .get(path.replace(workspaceId, other))
      .set('Authorization', outsider)
      .expect(404);
    await request(app)
      .get(path.replace(environmentId, otherEnv))
      .set('Authorization', owner)
      .expect(404);
    await request(app)
      .get(path.replace(projectId, otherProject))
      .set('Authorization', owner)
      .expect(404);
  }
});
it('disables, rejects stale versions, re-enables and archives safely', async () => {
  const r = await create();
  const url = base + '/' + r.id;
  const patch = (version: number, enabled: boolean) =>
    request(app).patch(url).set('Authorization', owner).send({ version, enabled });
  expect((await patch(1, false).expect(200)).body.data.nextEvaluationAt).toBeNull();
  expect(await evaluateDue(r, now)).toBeNull();
  await patch(1, true).expect(409);
  expect((await patch(2, true).expect(200)).body.data.nextEvaluationAt).toBeTruthy();
  await request(app).delete(url).set('Authorization', owner).expect(200);
  await request(app).get(url).set('Authorization', owner).expect(404);
});
it('rejects unsafe configurations and concurrent creation over quota', async () => {
  for (const invalid of [
    { threshold: 101 },
    { metric: 'ERROR_COUNT', threshold: 0.5 },
    { threshold: -1 },
    { minSamples: 0 },
    { frequencySeconds: 6 },
    { windowSeconds: 1 },
    { recoveryCount: 0 },
    { breachCount: 101 },
    { cooldownSeconds: -1 },
    { environmentId: otherEnv },
  ]) {
    await request(app)
      .post(base)
      .set('Authorization', owner)
      .send({ ...input, ...invalid })
      .expect(400);
  }
  await db.alertRule.createMany({
    data: Array.from({ length: 49 }, () => ({ ...config, enabled: false, environmentId })),
  });
  const results = await Promise.all(
    [owner, admin].map((token) => request(app).post(base).set('Authorization', token).send(input)),
  );
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
});

it('rolls back failed work and retries the unchanged claim', async () => {
  const rule = await create();
  await sample(0, 500);
  const failure = vi
    .spyOn(monitoringRepository, 'getOverviewSummary')
    .mockRejectedValueOnce(Error('temporary'));
  try {
    await expect(evaluateDue(rule, now)).rejects.toThrow('temporary');
  } finally {
    failure.mockRestore();
  }
  expect(await db.alertRule.findUnique({ where: { id: rule.id } })).toMatchObject({
    nextEvaluationAt: now,
    lastEvaluatedAt: null,
  });
  expect(await db.alertEvaluation.count({ where: { ruleId: rule.id } })).toBe(0);
  expect(await evaluateDue(rule, now)).toMatchObject({ state: 'FIRING' });
});
it('paginates a fixed due set without starving later rules or including disabled ones', async () => {
  const a = await create({ nextEvaluationAt: at(-30) });
  const b = await create({ nextEvaluationAt: at(-20) });
  await create({ nextEvaluationAt: at(-25), enabled: false });
  await create({ nextEvaluationAt: at(5) });
  const first = await discoverDue(now, 1);
  expect(first.map((r) => r.id)).toEqual([a.id]);
  const rest = await discoverDue(at(10), 5, { id: a.id, due: at(-30), cutoff: now });
  expect(rest.map((r) => r.id)).toEqual([b.id]);
});
it('filters history and retains the measurement definition across configuration changes', async () => {
  const r = await create();
  await sample(-1, 500);
  await evaluateDue(r, now);
  await sample(4, 200);
  await evaluateDue({ ...r, nextEvaluationAt: at(5) }, at(5));
  const url = base + '/' + r.id;
  await request(app)
    .patch(url)
    .set('Authorization', owner)
    .send({ version: 1, metric: 'REQUEST_COUNT', threshold: 100 })
    .expect(200);
  const response = await request(app)
    .get(url + '/events?type=BREACH')
    .set('Authorization', member)
    .expect(200);
  expect(response.body.data.total).toBe(1);
  expect(response.body.data.items[0].evaluation).toMatchObject({
    version: 1,
    threshold: 50,
    metric: 'ERROR_RATE',
  });
  const page = await request(app)
    .get(url + '/evaluations?outcome=HEALTHY&limit=1')
    .set('Authorization', member)
    .expect(200);
  expect(page.body.data.items[0]).toMatchObject({ state: 'NORMAL', value: 0 });
});

it('starts once and drains the active batch before shutdown', async () => {
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const discover = vi.fn(async () => [{ id: environmentId, version: 1, nextEvaluationAt: now }]);
  const evaluate = vi.fn(async () => {
    await gate;
    return null;
  });
  const scheduler = new AlertScheduler(discover, evaluate);
  vi.useFakeTimers();
  try {
    scheduler.start();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(60000);
    expect(discover).toHaveBeenCalledTimes(1);
    expect(evaluate).toHaveBeenCalledTimes(1);
    let stopped = false;
    const done = scheduler.stop().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    finish();
    await done;
    await vi.advanceTimersByTimeAsync(60000);
    expect(discover).toHaveBeenCalledTimes(1);
  } finally {
    finish();
    await scheduler.stop();
    vi.useRealTimers();
  }
});

it('retains the cutoff and bounds cleanup without crossing environments', async () => {
  const { retain } = await import('../../jobs/retention');
  const { env } = await import('../../config/env');
  await Promise.all([-3, -2, -1, 0, 1].map((n) => sample(n)));
  const when = at(env.TELEMETRY_RETENTION_DAYS * 86400);
  const run = (dry: boolean, scope = environmentId) => retain(when, dry, 2, scope);
  const count = () => db.telemetryEvent.count({ where: { environmentId } });
  expect(await run(true)).toMatchObject({ telemetry: 2 });
  expect(await run(false, otherEnv)).toMatchObject({ telemetry: 0 });
  expect(await count()).toBe(5);
  expect(await run(false)).toMatchObject({ telemetry: 2 });
  expect(await run(false)).toMatchObject({ telemetry: 1 });
  expect(await run(false)).toMatchObject({ telemetry: 0 });
  expect(await count()).toBe(2);
  expect(await db.telemetryEvent.count({ where: { environmentId, timestamp: now } })).toBe(1);
});
it('preserves active alert and transition evidence while pruning ordinary evaluations', async () => {
  const { retain } = await import('../../jobs/retention');
  const r = await create({ breachCount: 1, recoveryCount: 1, minSamples: 1 });
  await sample(-1, 500);
  await evaluateDue(r, now);
  const clean = () => retain(at(400 * 86400), false, 10, environmentId);
  expect(await clean()).toMatchObject({ evaluations: 0 });
  for (const t of [5, 10]) {
    await sample(t - 1);
    await evaluateDue({ ...r, nextEvaluationAt: at(t) }, at(t));
  }
  expect(await clean()).toMatchObject({ evaluations: 1 });
  expect(await db.alertEvent.count({ where: { ruleId: r.id } })).toBe(2);
});
