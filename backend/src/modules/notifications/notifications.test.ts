import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { createApp } from '../../app';
import { prisma } from '../../infrastructure/database/prisma';
import { generateAccessToken } from '../auth/auth.crypto';
import { notificationsService } from './notifications.service';

const app = createApp();
const NOTIF_TEST_DOMAIN = '@notif-test.pulseops.local';

async function createUser(prefix: string, emailVerified = true) {
  return prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}-${crypto.randomUUID()}${NOTIF_TEST_DOMAIN}`,
      passwordHash: null,
      emailVerified,
    },
  });
}

describe('In-App Workspace Invitations & Notifications', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await assertConnectedToTestDatabase(prisma);
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma);
    const testUsers = await prisma.user.findMany({
      where: { email: { endsWith: NOTIF_TEST_DOMAIN } },
      select: { id: true },
    });
    const userIds = testUsers.map((u) => u.id);
    if (userIds.length > 0) {
      const memberships = await prisma.workspaceMember.findMany({
        where: { userId: { in: userIds } },
        select: { workspaceId: true },
      });
      const wsIds = [...new Set(memberships.map((m) => m.workspaceId))];
      if (wsIds.length > 0) {
        await prisma.workspace.deleteMany({
          where: { id: { in: wsIds } },
        });
      }
      await prisma.user.deleteMany({
        where: { id: { in: userIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('creates persistent notification for existing user, supports mark-read, and blocks cross-user access', async () => {
    const owner = await createUser('owner');
    const invitee = await createUser('invitee');
    const outsider = await createUser('outsider');

    const ownerToken = generateAccessToken(owner.id);
    const session = async (userId: string) => {
      const sessionFamilyId = crypto.randomUUID();
      await prisma.userSession.create({
        data: {
          userId,
          sessionFamilyId,
          refreshTokenHash: crypto.randomUUID(),
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      return generateAccessToken(userId, sessionFamilyId);
    };
    const inviteeToken = await session(invitee.id);
    const outsiderToken = await session(outsider.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Notif Workspace' });
    const wsId = wsRes.body.data.workspace.id as string;

    const invRes = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: invitee.email, role: 'ADMIN' });
    expect(invRes.status).toBe(201);
    const invitationId = invRes.body.data.invitation.id as string;

    // Invitee sees unread count = 1 and notification without raw token
    const countRes = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${inviteeToken}`);
    expect(countRes.status).toBe(200);
    expect(countRes.body.data.unreadCount).toBe(1);

    const listRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${inviteeToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.notifications).toHaveLength(1);
    const notif = listRes.body.data.notifications[0];
    expect(notif.invitationId).toBe(invitationId);
    expect(notif.metadata.workspaceName).toBe('Notif Workspace');
    expect(notif.metadata.role).toBe('ADMIN');
    expect(notif.metadata.token).toBeUndefined();
    expect(notif.metadata.tokenHash).toBeUndefined();

    // Outsider cannot read or mark invitee's notification as read
    const outsiderMark = await request(app)
      .patch(`/api/v1/notifications/${notif.id}/read`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(outsiderMark.status).toBe(404);

    // Outsider cannot accept or decline invitee's invitation
    const outsiderAccept = await request(app)
      .post(`/api/v1/invitations/${invitationId}/accept`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(outsiderAccept.status).toBe(403);

    const outsiderDecline = await request(app)
      .post(`/api/v1/invitations/${invitationId}/decline`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(outsiderDecline.status).toBe(403);

    // Invitee marks notification as read -> unread count becomes 0
    const markRes = await request(app)
      .patch(`/api/v1/notifications/${notif.id}/read`)
      .set('Authorization', `Bearer ${inviteeToken}`);
    expect(markRes.status).toBe(200);
    expect(markRes.body.data.notification.readAt).not.toBeNull();

    const countAfter = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${inviteeToken}`);
    expect(countAfter.body.data.unreadCount).toBe(0);
  });

  it('associates pending invitations for unknown emails upon verified signup without duplicates or auto-join', async () => {
    const owner = await createUser('deferred-owner');
    const ownerToken = generateAccessToken(owner.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Deferred WS' });
    const wsId = wsRes.body.data.workspace.id as string;

    const futureEmail = `future-${crypto.randomUUID()}${NOTIF_TEST_DOMAIN}`;
    const invRes = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: futureEmail, role: 'MEMBER' });
    expect(invRes.status).toBe(201);

    // User later signs up with verified email
    const newUser = await prisma.user.create({
      data: {
        name: 'Future User',
        email: futureEmail,
        passwordHash: null,
        emailVerified: true,
      },
    });

    // Associate pending invitations (run twice to verify idempotency)
    await notificationsService.associatePendingInvitationsForUser(newUser);
    await notificationsService.associatePendingInvitationsForUser(newUser);

    const notifs = await prisma.notification.findMany({ where: { userId: newUser.id } });
    expect(notifs).toHaveLength(1);

    // User is NOT auto-added to workspace
    const membership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wsId, userId: newUser.id } },
    });
    expect(membership).toBeNull();
  });

  it('handles concurrent accept requests atomically, decline, expired, and archived workspace restrictions', async () => {
    const owner = await createUser('conc-owner');
    const invitee1 = await createUser('conc-inv1');
    const invitee2 = await createUser('conc-inv2');
    const invitee3 = await createUser('conc-inv3');

    const ownerToken = generateAccessToken(owner.id);
    const inv1Token = generateAccessToken(invitee1.id);
    const inv2Token = generateAccessToken(invitee2.id);
    const inv3Token = generateAccessToken(invitee3.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Concurrent Inv WS' });
    const wsId = wsRes.body.data.workspace.id as string;

    // 1. Concurrent accept test
    const inv1Res = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: invitee1.email, role: 'MEMBER' });
    const inv1Id = inv1Res.body.data.invitation.id as string;

    const [acceptA, acceptB] = await Promise.all([
      request(app)
        .post(`/api/v1/invitations/${inv1Id}/accept`)
        .set('Authorization', `Bearer ${inv1Token}`),
      request(app)
        .post(`/api/v1/invitations/${inv1Id}/accept`)
        .set('Authorization', `Bearer ${inv1Token}`),
    ]);
    const statuses = [acceptA.status, acceptB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const memberCount = await prisma.workspaceMember.count({
      where: { workspaceId: wsId, userId: invitee1.id },
    });
    expect(memberCount).toBe(1);

    // 2. Decline test + cannot accept after decline
    const inv2Res = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: invitee2.email, role: 'MEMBER' });
    const inv2Id = inv2Res.body.data.invitation.id as string;

    const declineRes = await request(app)
      .post(`/api/v1/invitations/${inv2Id}/decline`)
      .set('Authorization', `Bearer ${inv2Token}`);
    expect(declineRes.status).toBe(200);

    const acceptAfterDecline = await request(app)
      .post(`/api/v1/invitations/${inv2Id}/accept`)
      .set('Authorization', `Bearer ${inv2Token}`);
    expect(acceptAfterDecline.status).toBe(400);
    expect(acceptAfterDecline.body.error.code).toBe('INVITATION_DECLINED');

    // 3. Expired invitation rejected
    const expiredInv = await prisma.workspaceInvitation.create({
      data: {
        workspaceId: wsId,
        email: invitee3.email,
        role: 'MEMBER',
        tokenHash: crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex'),
        invitedById: owner.id,
        invitedUserId: invitee3.id,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const expiredAccept = await request(app)
      .post(`/api/v1/invitations/${expiredInv.id}/accept`)
      .set('Authorization', `Bearer ${inv3Token}`);
    expect(expiredAccept.status).toBe(400);
    expect(expiredAccept.body.error.code).toBe('INVITATION_EXPIRED');

    // 4. Archived workspace blocks accepting pending invitation
    const inv3Res = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: invitee3.email, role: 'MEMBER' });
    const inv3Id = inv3Res.body.data.invitation.id as string;

    await request(app)
      .post(`/api/v1/workspaces/${wsId}/archive`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const archivedAccept = await request(app)
      .post(`/api/v1/invitations/${inv3Id}/accept`)
      .set('Authorization', `Bearer ${inv3Token}`);
    expect(archivedAccept.status).toBe(403);
    expect(archivedAccept.body.error.code).toBe('WORKSPACE_ARCHIVED');
  });
});
