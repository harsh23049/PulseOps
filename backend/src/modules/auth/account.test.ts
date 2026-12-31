import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, it, expect } from 'vitest';
import request from 'supertest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { createApp } from '../../app';
import { prisma as db } from '../../infrastructure/database/prisma';
import { env } from '../../config/env';
import { digest } from '../mail/delivery';
import { generateAccessToken, hashPassword } from './auth.crypto';
const app = createApp();
const base = '/api/v1/auth/account';
const userId = randomUUID(),
  other = randomUUID(),
  second = randomUUID();
const auth = (id = userId, sid = id) => 'Bearer ' + generateAccessToken(id, sid);
const post = (path: string, data: object, id = userId) =>
  request(app)
    .post(base + path)
    .set('Authorization', auth(id))
    .send(data);
const token = () => randomUUID().replaceAll('-', '') + 'abcdefghijk';
const current = 'Strong-Pass123!';
const smtp = env.SMTP_HOST;
beforeAll(async () => {
  await assertConnectedToTestDatabase(db);
  env.SMTP_HOST = undefined;
  await db.user.createMany({
    data: [
      {
        id: userId,
        passwordHash: await hashPassword(current),
        email: userId + '@account.test',
        name: 'Account tester',
      },
      { id: other, email: other + '@account.test', name: 'Other user' },
    ],
  });
  await db.userSession.createMany({
    data: [userId, other, second].map((id) => ({
      userId: id === second ? userId : id,
      sessionFamilyId: id,
      refreshTokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 3600000),
    })),
  });
});
afterAll(async () => {
  env.SMTP_HOST = smtp;
  await assertConnectedToTestDatabase(db);
  await db.user.deleteMany({ where: { id: { in: [userId, other] } } });
});
it('reports disabled SMTP for known and unknown accounts', async () => {
  for (const id of [userId, randomUUID()])
    await post('/forgot', { email: id + '@account.test' }).expect(503);
});
it('binds verification to the signed-in user and consumes it once', async () => {
  const code = token();
  await db.mailDelivery.create({
    data: {
      purpose: 'VERIFY',
      userId,
      tokenHash: digest(code),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  await post('/verify', { token: code }, other).expect(400);
  await post('/verify', { token: code }).expect(200);
  await post('/verify', { token: code }).expect(400);
});
it('cannot unlink the last authentication method', async () => {
  await db.oAuthAccount.create({
    data: { userId: other, provider: 'google', providerAccountId: randomUUID() },
  });
  await post('/unlink', { current }, other).expect(403);
  expect(await db.oAuthAccount.count({ where: { userId: other } })).toBe(1);
});
it('revokes only owned session families', async () => {
  await request(app)
    .delete(base + '/sessions/' + second)
    .set('Authorization', auth(other))
    .expect(404);
  await request(app)
    .delete(base + '/sessions/' + second)
    .set('Authorization', auth())
    .expect(200);
  await request(app).get(base).set('Authorization', auth(userId, second)).expect(401);
  await request(app).get(base).set('Authorization', auth()).expect(200);
});
it('rejects expired reset tokens and wrong password changes', async () => {
  const code = token();
  await db.mailDelivery.create({
    data: { purpose: 'RESET', userId, tokenHash: digest(code), expiresAt: new Date(0) },
  });
  await post('/reset', { token: code, password: 'New-password1' }).expect(400);
  await post('/password', { current: 'incorrect', password: 'New-password1' }).expect(403);
});
it('serializes simultaneous resets and invalidates all active sessions', async () => {
  const code = token();
  await db.mailDelivery.create({
    data: {
      purpose: 'RESET',
      userId,
      tokenHash: digest(code),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  const results = await Promise.all(
    [1, 2].map(() => post('/reset', { token: code, password: 'New-password1' })),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  await request(app).get(base).set('Authorization', auth()).expect(401);
});
