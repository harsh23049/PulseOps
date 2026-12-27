import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { type AlertRule } from '@prisma/client';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { prisma as db } from '../../infrastructure/database/prisma';
import { createApp } from '../../app';
import { generateAccessToken } from '../auth/auth.crypto';
import { notificationsRepository } from '../notifications/notifications.repository';
import { recordTransition } from './detection';
import { workspacesRepository } from '../workspaces/workspaces.repository';

import { discoverDue, evaluateDue } from '../alerts/evaluation.service';
import { ruleConfig } from '../alerts/alerts.validation';

const app = createApp();
const ids = Array.from({ length: 4 }, () => crypto.randomUUID());
const [owner, admin, member, outsider] = ids.map((id) => 'Bearer ' + generateAccessToken(id, id));
const workspaceId = crypto.randomUUID(),
  projectId = crypto.randomUUID(),
  environmentId = crypto.randomUUID();
const other = crypto.randomUUID(),
  otherEnv = crypto.randomUUID(),
  otherProject = crypto.randomUUID();
const base = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/alerts`;
const now = new Date('2026-01-01T00:00:00Z');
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
beforeEach(async () => {
  vi.restoreAllMocks();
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
const url = '/api/v1/workspaces/' + workspaceId + '/incidents';
const get = (suffix = '', auth = owner) =>
  request(app)
    .get(url + suffix)
    .set('Authorization', auth);
const post = (id: string, action: string, body: object, auth = owner) =>
  request(app)
    .post(url + '/' + id + '/' + action)
    .set('Authorization', auth)
    .send(body);
const rows = () =>
  db.incident.findMany({
    where: { rule: { environmentId } },
    orderBy: { detectedAt: 'asc' },
    include: {
      timeline: { orderBy: { sequence: 'asc' } },
      trigger: { include: { evaluation: true } },
    },
  });
const notices = () =>
  db.notification.findMany({ where: { userId: { in: ids }, type: 'INCIDENT' } });
async function tick(rule: AlertRule, time: number, status = 500) {
  await sample(time - 1, status);
  return evaluateDue({ ...rule, nextEvaluationAt: at(time) }, at(time));
}
async function open() {
  const rule = await create();
  await tick(rule, 0);
  return { rule, id: (await rows())[0].id };
}
it('waits through insufficient data and pending before recording evidence', async () => {
  const rule = await create({ breachCount: 2 });
  expect((await evaluateDue(rule, now))?.state).toBe('INSUFFICIENT_DATA');
  expect((await tick(rule, 5))?.state).toBe('PENDING');
  expect(await rows()).toHaveLength(0);
  await tick(rule, 10);
  expect(await rows()).toMatchObject([
    {
      severity: 'WARNING',
      detectedAt: at(10),
      trigger: { evaluation: { threshold: 50, value: 100, windowStart: at(5) } },
    },
  ]);
});
it('serializes workers and deduplicates event and notification replay', async () => {
  const r = await create();
  await sample(-1, 500);
  await Promise.all([evaluateDue(r, now), evaluateDue(r, now)]);
  await tick(r, 5);
  const [i] = await rows();
  await db.$transaction(async (tx) => {
    await recordTransition(tx, r, i.trigger);
    expect(await notificationsRepository.incident(tx, workspaceId, i.timeline[1])).toEqual([]);
  });
  expect(await rows()).toMatchObject([{ timeline: [{ type: 'CREATED' }, { type: 'BREACH' }] }]);
  expect((await notices()).map((n) => n.userId).sort()).toEqual(ids.slice(0, 3).sort());
});
it('rolls back on inbox failure and rediscovers due work after restart', async () => {
  const r = await create();
  vi.spyOn(notificationsRepository, 'incident').mockRejectedValueOnce(Error('inbox'));
  await expect(tick(r, 0)).rejects.toThrow('inbox');
  expect(await rows()).toHaveLength(0);
  expect(await db.alertEvent.count({ where: { ruleId: r.id } })).toBe(0);
  const due = (await discoverDue(now, 100)).find((d) => d.id === r.id)!;
  await evaluateDue(due, now);
  expect(await rows()).toHaveLength(1);
  expect(await notices()).toHaveLength(3);
});
it.each([true, false])(
  'reconciles only a continuing historical breach (%s), silently',
  async (active) => {
    const { rule, id } = await open();
    // Simulate the Phase 2 schema on this test fixture only.
    await db.incident.delete({ where: { id } });
    await tick(rule, 5, active ? 500 : 200);
    await tick(rule, 10, active ? 500 : 200);
    expect((await rows()).map((i) => i.detectedAt)).toEqual(active ? [now] : []);
    expect(await notices()).toEqual([]);
  },
);
it('records recovery, rebreach and cooldown, then opens a separate episode', async () => {
  const { rule, id } = await open();
  await post(id, 'acknowledge', { version: 1 }, member).expect(200);
  await tick(rule, 5, 200);
  expect(await rows()).toMatchObject([
    { status: 'ACKNOWLEDGED', conditionActive: false, recoveredAt: at(5) },
  ]);
  await tick(rule, 10);
  expect(await rows()).toMatchObject([
    { detectedAt: now, conditionActive: true, recoveredAt: null },
  ]);
  await tick(rule, 15, 200);
  await post(id, 'resolve', { version: 5, resolutionNotes: 'fixed' }).expect(200);
  await tick(rule, 20);
  const all = await rows();
  expect(all).toMatchObject([
    { status: 'RESOLVED', resolutionNotes: 'fixed' },
    { status: 'OPEN', trigger: { notificationSuppressed: true } },
  ]);
  expect(all[0].timeline.map((e) => e.type)).toEqual([
    'CREATED',
    'BREACH',
    'ACKNOWLEDGED',
    'RECOVERY',
    'REBREACH',
    'RECOVERY',
    'RESOLVED',
  ]);
  expect(await notices()).toHaveLength(12);
});
it('keeps resolved but firing visible until recovery, never reopens', async () => {
  const { rule, id } = await open();
  await post(id, 'resolve', { version: 1 }).expect(200);
  await tick(rule, 5);
  expect(await rows()).toMatchObject([{ conditionActive: true, status: 'RESOLVED' }]);
  await post(id, 'acknowledge', { version: 2 }).expect(409);
  await post(id, 'resolve', { version: 2 }).expect(409);
  await tick(rule, 10, 200);
  expect(await rows()).toMatchObject([{ conditionActive: false, status: 'RESOLVED' }]);
});
it('rejects racing, stale and repeated updates', async () => {
  const { id } = await open();
  const res = await Promise.all(
    [member, owner].map((a) => post(id, 'acknowledge', { version: 1 }, a)),
  );
  expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
  await post(id, 'acknowledge', { version: 2 }).expect(409);
  await post(id, 'severity', { version: 1, severity: 'INFO' }).expect(409);
  expect((await rows())[0].timeline).toHaveLength(3);
});
it('preserves history when disabled and archived', async () => {
  const { rule, id } = await open();
  await request(app)
    .patch(base + '/' + rule.id)
    .set('Authorization', admin)
    .send({ version: 1, enabled: false })
    .expect(200);
  await request(app)
    .delete(base + '/' + rule.id)
    .set('Authorization', owner)
    .expect(200);
  await get('/' + id).expect(200);
  expect((await rows())[0].timeline.slice(-2).map((e) => e.type)).toEqual([
    'RULE_DISABLED',
    'RULE_ARCHIVED',
  ]);
});
it('checks nested scopes, foreign membership, comments and permissions', async () => {
  const { id } = await open();
  for (const suffix of ['', '/timeline', '/comments', '/events']) {
    await get('/' + id + suffix, outsider).expect(403);
    await request(app)
      .get(url.replace(workspaceId, other) + '/' + id + suffix)
      .set('Authorization', outsider)
      .expect(404);
  }
  await post(id, 'comments', { body: 'x' }, outsider).expect(403);
  for (const a of ['severity', 'assign', 'resolve']) await post(id, a, {}, member).expect(403);
  await post(id, 'resolve', { version: 1 }, admin).expect(403);
  const foreign = await db.workspaceMember.findFirstOrThrow({ where: { workspaceId: other } });
  await post(id, 'assign', { version: 1, assigneeId: foreign.id }).expect(404);
  await get('?projectId=' + otherProject + '&environmentId=' + environmentId).expect(404);
  for (const q of ['projectId=' + otherProject, 'environmentId=' + otherEnv])
    expect((await get('?' + q)).body.data.total).toBe(0);
  for (const q of [
    'limit=101',
    'page=0',
    'source=UNKNOWN',
    'status=x',
    'from=no',
    'workspaceId=' + other,
  ])
    await get('?' + q).expect(400);
  for (const body of ['   ', 'x'.repeat(2001)])
    await post(id, 'comments', { body }, member).expect(400);
});
it('updates severity, summary and filtered history', async () => {
  const { id } = await open();
  await post(id, 'severity', { version: 1, severity: 'CRITICAL' }, admin).expect(200);
  expect((await get('/summary?severity=CRITICAL')).body.data).toMatchObject({
    OPEN: 1,
    criticalActive: 1,
  });
  expect((await get('/' + id + '/events')).body.data.items[0].alertEvent.evaluation.value).toBe(
    100,
  );
  expect((await get('/' + id + '/timeline?limit=1&page=2')).body.data.items[0].type).toBe('BREACH');
  expect(await notices()).toHaveLength(6);
});
it('rejects unbound tokens and recovers a missed push from the authorized inbox', async () => {
  const sockets = await import('../../sockets');
  vi.spyOn(sockets, 'emitNotificationToUser').mockImplementationOnce(() => {
    throw Error('offline');
  });
  const { id } = await open();
  await get('/' + id, 'Bearer ' + generateAccessToken(ids[0])).expect(401);
  const response = await request(app)
    .get('/api/v1/notifications')
    .set('Authorization', owner)
    .expect(200);
  expect(response.body.data.notifications).toMatchObject([
    { metadata: { incidentId: id, eventType: 'BREACH' } },
  ]);
  expect(await notices()).toHaveLength(3);
});
it('blocks revoked session families from the inbox and incident details', async () => {
  const { id } = await open();
  const sid = crypto.randomUUID();
  await db.userSession.create({
    data: {
      userId: ids[0],
      sessionFamilyId: sid,
      refreshTokenHash: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 60000),
      revokedAt: new Date(),
    },
  });
  const auth = 'Bearer ' + generateAccessToken(ids[0], sid);
  await get('/' + id, auth).expect(401);
  await request(app).get('/api/v1/notifications').set('Authorization', auth).expect(401);
});
it('assigns, unassigns, records removal and retains plain text attribution', async () => {
  const { id } = await open();
  const target = await db.workspaceMember.findFirstOrThrow({ where: { userId: ids[2] } });
  await post(id, 'assign', { version: 1, assigneeId: target.id }, admin).expect(200);
  expect((await notices()).filter((n) => n.userId === ids[2])).toHaveLength(2);
  expect(await notices()).toHaveLength(4);
  await post(id, 'assign', { version: 2, assigneeId: null }).expect(200);
  await post(id, 'assign', { version: 3, assigneeId: target.id }).expect(200);
  const body = '<b>investigation</b>';
  await post(id, 'comments', { body }, member).expect(201);
  await workspacesRepository.removeMemberTransactional({ workspaceId, memberId: target.id });
  expect((await notices()).filter((n) => n.userId === ids[2])).toHaveLength(0);
  expect((await get('/' + id + '/comments')).body.data.items).toMatchObject([
    { body, authorName: 'Alert test' },
  ]);
  await get('/' + id, member).expect(403);
  const [i] = await rows();
  expect(i.assigneeId).toBeNull();
  expect(i.timeline.at(-1)?.metadata).toMatchObject({ reason: 'MEMBER_REMOVED' });
});
