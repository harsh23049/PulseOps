import { collect } from '../investigations/evidence';
import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { prisma as db } from '../../infrastructure/database/prisma';
import { createApp } from '../../app';
import { generateAccessToken } from '../auth/auth.crypto';
import { notificationsRepository } from '../notifications/notifications.repository';
import { CheckScheduler } from '../../jobs/checks.scheduler';
import { env } from '../../config/env';
import { claim, finish } from './execution';
import { config } from './checks.validation';
import { analytics } from './analytics';
const app = createApp();
const ids = Array.from({ length: 4 }, () => crypto.randomUUID());
const [owner, admin, member, outsider] = ids.map((id) => 'Bearer ' + generateAccessToken(id, id));
const workspaceId = crypto.randomUUID(),
  projectId = crypto.randomUUID(),
  environmentId = crypto.randomUUID();
const other = crypto.randomUUID(),
  otherEnv = crypto.randomUUID(),
  otherProject = crypto.randomUUID();
const base = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/health-checks`;
const now = new Date('2024-01-01T00:00:00Z');
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
beforeAll(async () => {
  await assertConnectedToTestDatabase(db);
  await db.user.createMany({
    data: ids.map((id) => ({ id, name: 'Health test', email: id + '@health-test.local' })),
  });
  await db.userSession.createMany({
    data: ids.map((userId) => ({
      userId,
      sessionFamilyId: userId,
      refreshTokenHash: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 3600000),
    })),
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

async function cleanup() {
  await assertConnectedToTestDatabase(db);
  const where = { check: { environmentId } };
  await db.incident.deleteMany({ where: { healthCheck: { environmentId } } });
  await db.healthCheckResult.deleteMany({ where });
  await db.healthCheck.deleteMany({ where: { environmentId } });
}
beforeEach(async () => {
  vi.restoreAllMocks();
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await db.projectEnvironment.deleteMany({ where: { projectId } });
  await db.project.deleteMany({ where: { workspaceId } });
  await db.workspace.deleteMany({ where: { id: { in: [workspaceId, other] } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});
const input = {
  name: 'Checkout',
  url: 'https://93.184.216.34/health',
  failureCount: 2,
  recoveryCount: 2,
  intervalSeconds: 30,
};
const create = () =>
  db.healthCheck.create({ data: { ...config.parse(input), environmentId, nextCheckAt: now } });
const get = (suffix = '', auth = owner) =>
  request(app)
    .get(base + suffix)
    .set('Authorization', auth);
const post = (auth = owner, data = input) =>
  request(app).post(base).set('Authorization', auth).send(data);
const patch = (id: string, changes: object) =>
  request(app)
    .patch(base + '/' + id)
    .set('Authorization', admin)
    .send({ version: 1, ...changes });
const bad = { failure: 'STATUS' as const, latencyMs: 60, status: 503 };
const good = { failure: null, latencyMs: 10, status: 200 };
const blocked = { failure: 'POLICY' as const, latencyMs: null, status: null };
const take = (t = 0) => claim(at(t), () => at(t));
async function tick(t: number, o: import('./probe').Observation = good) {
  const job = await take(t);
  expect(job).toBeTruthy();
  await finish(job!, o, at(t), at(t));
  return db.healthCheck.findUniqueOrThrow({ where: { id: job!.check.id } });
}
const incidents = () =>
  db.incident.findMany({
    where: { healthCheck: { environmentId } },
    include: { healthTrigger: true, timeline: { orderBy: { sequence: 'asc' } } },
    orderBy: { detectedAt: 'asc' },
  });
const notices = () => db.notification.count({ where: { userId: ids[0], type: 'INCIDENT' } });
it('enforces session, roles and each parent scope', async () => {
  await post(member).expect(403);
  await post(outsider).expect(403);
  const c = (await post(admin).expect(201)).body.data;
  expect(c.state).toBe('UNKNOWN');
  expect(c.leaseId).toBeUndefined();
  await get('/' + c.id, member).expect(200);
  for (const suffix of ['', '/results', '/analytics', '/incidents']) {
    await get('/' + c.id + suffix, outsider).expect(403);
    for (const [from, to] of [
      [projectId, otherProject],
      [environmentId, otherEnv],
      [workspaceId, other],
    ]) {
      await request(app)
        .get(base.replace(from, to) + '/' + c.id + suffix)
        .set('Authorization', from === workspaceId ? outsider : member)
        .expect(404);
    }
  }
  await request(app)
    .delete(base + '/' + c.id)
    .set('Authorization', member)
    .expect(403);
  await get('?limit=101').expect(400);
  await post(owner, { ...input, url: 'http://169.254.169.254/' }).expect(400);
  await patch(c.id, { url: 'http://[::1]/' }).expect(400);
  await patch(c.id, { timeoutMs: 9999999 }).expect(400);
  await patch(c.id, { intervalSeconds: 1 }).expect(400);
  await patch(c.id, { enabled: false }).expect(200);
  await patch(c.id, { enabled: true }).expect(409);
  expect((await get('/' + c.id)).body.data.nextCheckAt).toBeNull();
});
it.each(['CHECK_ENV_LIMIT', 'CHECK_WORKSPACE_LIMIT'] as const)(
  'serializes concurrent %s admissions',
  async (key) => {
    const old = env[key];
    env[key] = 1;
    try {
      expect((await Promise.all([post(), post()])).map((r) => r.status).sort()).toEqual([201, 409]);
    } finally {
      env[key] = old;
    }
  },
);
it('leases once, retries expired work after restart and rejects late completion', async () => {
  await create();
  const jobs = (await Promise.all([take(), take()])).filter(Boolean);
  expect(jobs).toHaveLength(1);
  const retry = await take(15);
  expect(retry?.scheduledAt).toEqual(now);
  expect(await finish(jobs[0]!, bad, now, at(15))).toBe(false);
  expect(await finish(retry!, good, at(15), at(15))).toBe(true);
  expect(await finish(retry!, bad, at(15), at(15))).toBe(false);
});
it('invalidates an in-flight result on reconfiguration', async () => {
  const c = await create();
  const job = await take();
  await patch(c.id, { name: 'Updated' }).expect(200);
  expect(await finish(job!, bad, now, now)).toBe(false);
  expect(await db.healthCheckResult.count({ where: { checkId: c.id } })).toBe(0);
});
it.each(['CHECK_CONCURRENCY', 'CHECK_TENANT_CONCURRENCY'] as const)(
  'limits concurrent leases by %s',
  async (key) => {
    const old = env[key];
    env[key] = 1;
    try {
      await create();
      await create();
      // Admission is global. A historical lease clock would resurrect expired browser fixtures.
      const admission = new Date();
      expect(await claim(now, () => admission)).toBeTruthy();
      expect(await claim(now, () => admission)).toBeNull();
    } finally {
      env[key] = old;
    }
  },
);
it('shares ticks and drains the active probe on shutdown', async () => {
  await create();
  let release!: () => void;
  const pending = new Promise<void>((r) => {
    release = r;
  });
  const send = vi.fn(async () => {
    await pending;
    return good;
  });
  const scheduler = new CheckScheduler(send, () => now);
  const task = scheduler.tick();
  expect(scheduler.tick()).toBe(task);
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
  const stopped = scheduler.stop();
  release();
  await stopped;
  expect(await take()).toBeNull();
});
it('isolates worker failure and coalesces missed slots', async () => {
  await create();
  await create();
  const send = vi.fn(async () => good).mockRejectedValueOnce(Error());
  await new CheckScheduler(send, () => at(93)).tick();
  expect(send).toHaveBeenCalledTimes(2);
  expect(
    await db.healthCheckResult.findMany({ where: { check: { environmentId } } }),
  ).toMatchObject([{ scheduledAt: at(90), skipped: 3 }]);
});
it('distinguishes policy blocks, failures, durable recovery and cooldown', async () => {
  const c = await create();
  expect((await tick(0)).state).toBe('UP');
  expect((await tick(30, bad)).state).toBe('DEGRADED');
  expect((await tick(60, blocked)).state).toBe('BLOCKED');
  expect((await tick(90, bad)).state).toBe('DEGRADED');
  expect(await incidents()).toHaveLength(0);
  expect((await tick(120, bad)).state).toBe('DOWN');
  await tick(150, bad);
  expect(await incidents()).toMatchObject([
    { source: 'HEALTH_CHECK', detectedAt: at(120), healthTrigger: { status: 503 }, status: 'OPEN' },
  ]);
  expect(await notices()).toBe(1);
  expect((await tick(180)).state).toBe('DOWN');
  expect((await tick(210)).state).toBe('UP');
  expect(await incidents()).toMatchObject([
    { conditionActive: false, status: 'OPEN', recoveredAt: at(210) },
  ]);
  await tick(240, bad);
  await tick(270, bad);
  expect(await incidents()).toMatchObject([{ conditionActive: true, detectedAt: at(120) }]);
  expect(await notices()).toBe(2);
  const [i] = await incidents();
  const url = '/api/v1/workspaces/' + workspaceId + '/incidents/' + i.id;
  await request(app)
    .post(url + '/resolve')
    .set('Authorization', owner)
    .send({ version: i.version })
    .expect(200);
  await tick(300);
  await tick(330);
  await tick(360, bad);
  await tick(390, bad);
  expect(await notices()).toBe(4);
  expect(await incidents()).toMatchObject([
    { status: 'RESOLVED' },
    { status: 'OPEN', healthTrigger: { notificationSuppressed: true } },
  ]);
  expect((await get('/' + c.id + '/incidents')).body.data.total).toBe(2);
  await request(app)
    .delete(base + '/' + c.id)
    .set('Authorization', admin)
    .expect(200);
  await request(app).get(url).set('Authorization', owner).expect(200);
  expect((await incidents())[1].timeline.at(-1)?.type).toBe('CHECK_ARCHIVED');
});
it('rolls back a failed notification and refuses mismatched source evidence', async () => {
  const c = await create();
  await tick(0, bad);
  vi.spyOn(notificationsRepository, 'incident').mockRejectedValueOnce(Error('rollback'));
  const job = await take(30);
  await expect(finish(job!, bad, at(30), at(30))).rejects.toThrow('rollback');
  expect(await incidents()).toHaveLength(0);
  expect(await finish(job!, bad, at(30), at(30))).toBe(true);
  const [i] = await incidents();
  const otherCheck = await create();
  await expect(
    db.incident.update({ where: { id: i.id }, data: { healthCheckId: otherCheck.id } }),
  ).rejects.toThrow();
  await expect(
    db.incident.update({ where: { id: i.id }, data: { source: 'ALERT_RULE' } }),
  ).rejects.toThrow();
  expect((await incidents())[0].healthCheckId).toBe(c.id);
});
it('uses inclusive execution bounds, excludes future observations and counts gaps separately', async () => {
  const c = await create();
  expect(await analytics(environmentId, [c.id], '1h', at(-1))).toMatchObject([
    { uptime: null, p95: null, completed: 0 },
  ]);
  await tick(0);
  await tick(90, bad);
  await tick(120, blocked);
  await tick(3600);
  await tick(3630, bad);
  const [stats] = await analytics(environmentId, [c.id], '1h', at(3600));
  expect(stats).toMatchObject({
    completed: 4,
    successful: 2,
    failed: 1,
    blocked: 1,
    missing: 117,
    lastSuccess: at(3600),
    lastFailure: at(90),
  });
  expect(stats.uptime).toBeCloseTo(200 / 3);
  expect(stats.average).toBeCloseTo(80 / 3);
  expect(stats.p95).toBeCloseTo(55);
  expect(await analytics(otherEnv, [c.id], '1h', at(3600))).toEqual([]);
  expect((await analytics(environmentId, [c.id], '1h', at(3601)))[0].successful).toBe(1);
});
it('does not infer recovery during a policy block or missing slots', async () => {
  await create();
  await tick(0, bad);
  await tick(30, bad);
  await tick(60, good);
  expect(await tick(360, blocked)).toMatchObject({ active: true, state: 'BLOCKED', successes: 0 });
  expect((await tick(390, good)).state).toBe('DOWN');
  expect(await incidents()).toMatchObject([{ conditionActive: true, recoveredAt: null }]);
  expect(await notices()).toBe(1);
});
it('keeps disabled work idle and permits stopping after tightening configuration limits', async () => {
  const check = await create();
  await db.healthCheck.update({ where: { id: check.id }, data: { intervalSeconds: 1 } });
  const execute = vi.fn(async () => good);
  await new CheckScheduler(execute, () => now).tick();
  expect(execute).not.toHaveBeenCalled();
  expect((await get('/' + check.id)).body.data.state).toBe('BLOCKED');
  await patch(check.id, { enabled: false }).expect(200);
  expect(await take(360)).toBeNull();
  await patch(check.id, { version: 2, enabled: true, intervalSeconds: 30 }).expect(200);
  expect((await get('/' + check.id)).body.data).toMatchObject({ state: 'UNKNOWN', version: 3 });
});
it('filters evidence by source and bounds environment-scoped history', async () => {
  const check = await create();
  await tick(0, bad);
  await tick(30, bad);
  const path = '/api/v1/workspaces/' + workspaceId + '/incidents';
  const read = async (suffix: string) =>
    (
      await request(app)
        .get(path + suffix)
        .set('Authorization', member)
        .expect(200)
    ).body.data;
  const data = await read('?source=HEALTH_CHECK&environmentId=' + environmentId);
  expect(data.total).toBe(1);
  expect((await read('?source=ALERT_RULE')).total).toBe(0);
  expect((await read('?source=HEALTH_CHECK&environmentId=' + otherEnv)).total).toBe(0);
  expect((await read('/' + data.items[0].id + '/events')).items[0].result.status).toBe(503);
  await get('/' + check.id + '/results?limit=101').expect(400);
  await get('/' + check.id + '/analytics?range=all').expect(400);
});

it('preserves incident triggers and recovery evidence after pruning old observations', async () => {
  const { retain } = await import('../../jobs/retention');
  await create();
  await tick(0);
  await tick(30, bad);
  await tick(60, bad);
  const clean = () => retain(at(400 * 86400), false, 20, environmentId);
  expect(await clean()).toMatchObject({ observations: 0 });
  await tick(90);
  await tick(120);
  expect(await clean()).toMatchObject({ observations: 2 });
  expect((await incidents())[0].healthTrigger?.status).toBe(503);
  expect(await clean()).toMatchObject({ observations: 0 });
});
it('reconciles a lost check, retries a post-commit crash and rejects stale redelivery', async () => {
  const { dispatcher, producer, consumer, enqueue, processJob } =
    await import('../../jobs/distributed');
  const { connection } = await import('../../infrastructure/redis/client');
  const redis = connection(true);
  const queue = producer('checks', redis);
  const check = await create();
  const payload = { id: check.id, due: +now, version: check.version };
  const jobId = [check.id, check.version, +now].join('-');
  const execute = vi.fn(async () => good);
  let crash = true;
  const workers = [];
  try {
    const offline = connection();
    await offline.connect();
    const disconnected = producer('checks', offline);
    await disconnected.waitUntilReady();
    offline.disconnect();
    await expect(dispatcher(disconnected)(now)).rejects.toThrow();
    await disconnected.close();
    expect(
      (await db.healthCheck.findUniqueOrThrow({ where: { id: check.id } })).nextCheckAt,
    ).toEqual(now);
    await dispatcher(queue)(now);
    await (await queue.getJob(jobId))!.remove();
    await Promise.all([dispatcher(queue)(now), dispatcher(queue)(now)]);
    expect(await queue.getWaitingCount()).toBe(1);
    for (let i = 0; i < 2; i++)
      workers.push(
        consumer('checks', redis, async (kind, job) => {
          await processJob(kind, job, execute);
          if (crash) {
            crash = false;
            throw Error('lost acknowledgement');
          }
        }),
      );
    await vi.waitFor(async () => expect(await queue.getJob(jobId)).toBeUndefined(), {
      timeout: 6000,
    });
    expect(crash).toBe(false);
    const refreshed = await db.healthCheck.findUniqueOrThrow({ where: { id: check.id } });
    await enqueue(queue, [payload, { ...payload, version: 2, due: +refreshed.nextCheckAt! }]);
    await vi.waitFor(async () => expect(await queue.count()).toBe(0));
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await db.healthCheckResult.count({ where: { checkId: check.id } })).toBe(1);
  } finally {
    await Promise.all(workers.map((w) => w.close()));
    await queue.close();
    redis.disconnect();
  }
});

it('grounds availability investigation in the original observation and bounded snapshot', async () => {
  await create();
  await tick(0, bad);
  await tick(30, bad);
  const [incident] = await incidents();
  const row = await db.incidentInvestigation.create({
    data: {
      incidentId: incident.id,
      workspaceId,
      projectId,
      environmentId,
      requesterId: ids[0],
      provider: 'test',
      model: 'fixture',
    },
  });
  const { evidence, tools } = await collect(row, ids[0]);
  expect(evidence.find((e) => e.kind === 'HEALTH_CHECK_RESULT')).toMatchObject({
    reference: incident.healthTriggerId,
    content: { status: 503 },
  });
  expect(JSON.stringify(evidence)).not.toContain('https://');
  expect(tools.bytes).toBeLessThanOrEqual(env.AI_EVIDENCE_BYTES);
});
