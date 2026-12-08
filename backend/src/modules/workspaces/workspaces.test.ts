import crypto from 'node:crypto';
import { WorkspaceRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertConnectedToTestDatabase } from '../../../tests/dbGuard';
import { createApp } from '../../app';
import { prisma } from '../../infrastructure/database/prisma';
import { generateAccessToken } from '../auth/auth.crypto';
import { hasPermission } from './workspaces.rbac';

const app = createApp();
const WS_TEST_DOMAIN = '@ws-test.pulseops.local';

async function createTestUser(prefix: string, emailVerified = true) {
  const email = `${prefix}-${crypto.randomUUID()}${WS_TEST_DOMAIN}`;
  return prisma.user.create({
    data: {
      name: `${prefix} User`,
      email,
      passwordHash: null,
      emailVerified,
    },
  });
}

describe('Workspace RBAC, Membership & Invitations', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await assertConnectedToTestDatabase(prisma);
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma);
    const testUsers = await prisma.user.findMany({
      where: { email: { endsWith: WS_TEST_DOMAIN } },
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
        await prisma.projectApiKey.deleteMany({
          where: { environment: { project: { workspaceId: { in: wsIds } } } },
        });
        await prisma.projectEnvironment.deleteMany({
          where: { project: { workspaceId: { in: wsIds } } },
        });
        await prisma.project.deleteMany({
          where: { workspaceId: { in: wsIds } },
        });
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

  it('enforces centralized RBAC permission policy for OWNER, ADMIN, and MEMBER', () => {
    expect(hasPermission(WorkspaceRole.OWNER, 'workspace:archive')).toBe(true);
    expect(hasPermission(WorkspaceRole.OWNER, 'ownership:transfer')).toBe(true);
    expect(hasPermission(WorkspaceRole.OWNER, 'incident:resolve')).toBe(true);

    expect(hasPermission(WorkspaceRole.ADMIN, 'project:create')).toBe(true);
    expect(hasPermission(WorkspaceRole.ADMIN, 'api_key:manage')).toBe(true);
    expect(hasPermission(WorkspaceRole.ADMIN, 'member:invite')).toBe(true);
    expect(hasPermission(WorkspaceRole.ADMIN, 'incident:acknowledge')).toBe(true);
    expect(hasPermission(WorkspaceRole.ADMIN, 'incident:comment')).toBe(true);
    expect(hasPermission(WorkspaceRole.ADMIN, 'workspace:archive')).toBe(false);
    expect(hasPermission(WorkspaceRole.ADMIN, 'ownership:transfer')).toBe(false);
    expect(hasPermission(WorkspaceRole.ADMIN, 'incident:resolve')).toBe(false);

    expect(hasPermission(WorkspaceRole.MEMBER, 'workspace:read')).toBe(true);
    expect(hasPermission(WorkspaceRole.MEMBER, 'project:read')).toBe(true);
    expect(hasPermission(WorkspaceRole.MEMBER, 'incident:read')).toBe(true);
    expect(hasPermission(WorkspaceRole.MEMBER, 'incident:acknowledge')).toBe(true);
    expect(hasPermission(WorkspaceRole.MEMBER, 'incident:comment')).toBe(true);
    expect(hasPermission(WorkspaceRole.MEMBER, 'incident:resolve')).toBe(false);
    expect(hasPermission(WorkspaceRole.MEMBER, 'project:create')).toBe(false);
    expect(hasPermission(WorkspaceRole.MEMBER, 'api_key:manage')).toBe(false);
    expect(hasPermission(WorkspaceRole.MEMBER, 'member:invite')).toBe(false);
    expect(hasPermission(WorkspaceRole.MEMBER, 'member:remove')).toBe(false);
  });

  it('creates workspace with creator as OWNER and rejects duplicate slugs', async () => {
    const owner = await createTestUser('owner');
    const token = generateAccessToken(owner.id);
    const slug = `acme-${crypto.randomUUID().slice(0, 8)}`;

    const createRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Acme Corp', slug });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.workspace.currentUserRole).toBe('OWNER');

    const dupRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Acme Corp 2', slug });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('WORKSPACE_SLUG_EXISTS');
  });

  it('enforces invitation, verification, role management, last-owner protection, and ownership transfer', async () => {
    const owner = await createTestUser('own');
    const adminUser = await createTestUser('adm');
    const memberUser = await createTestUser('mem');
    const unverifiedUser = await createTestUser('unver', false);

    const ownerToken = generateAccessToken(owner.id);
    const adminToken = generateAccessToken(adminUser.id);
    const memberToken = generateAccessToken(memberUser.id);
    const unverifiedToken = generateAccessToken(unverifiedUser.id);

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'RBAC Workspace' });
    const wsId = wsRes.body.data.workspace.id as string;

    // Owner invites Admin and Member
    const invAdminRes = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: adminUser.email, role: 'ADMIN' });
    expect(invAdminRes.status).toBe(201);
    const adminInviteToken = invAdminRes.body.data.devInviteToken as string;
    expect(adminInviteToken).toBeTruthy();

    // Duplicate pending invitation rejected
    const dupInvRes = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: adminUser.email, role: 'ADMIN' });
    expect(dupInvRes.status).toBe(409);

    // Wrong user cannot accept invitation
    const wrongAccept = await request(app)
      .post('/api/v1/workspaces/invitations/accept')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ token: adminInviteToken });
    expect(wrongAccept.status).toBe(403);
    expect(wrongAccept.body.error.code).toBe('INVITATION_EMAIL_MISMATCH');

    // Admin accepts invitation
    const acceptAdmin = await request(app)
      .post('/api/v1/workspaces/invitations/accept')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ token: adminInviteToken });
    expect(acceptAdmin.status).toBe(200);
    expect(acceptAdmin.body.data.workspace.currentUserRole).toBe('ADMIN');

    // Unverified email user cannot accept invitation
    const invUnver = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: unverifiedUser.email, role: 'MEMBER' });
    const unverAccept = await request(app)
      .post('/api/v1/workspaces/invitations/accept')
      .set('Authorization', `Bearer ${unverifiedToken}`)
      .send({ token: invUnver.body.data.devInviteToken });
    expect(unverAccept.status).toBe(403);
    expect(unverAccept.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    // Admin cannot invite ADMIN, but CAN invite MEMBER
    const adminInvAdmin = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: memberUser.email, role: 'ADMIN' });
    expect(adminInvAdmin.status).toBe(403);

    const adminInvMember = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: memberUser.email, role: 'MEMBER' });
    expect(adminInvMember.status).toBe(201);

    await request(app)
      .post('/api/v1/workspaces/invitations/accept')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ token: adminInvMember.body.data.devInviteToken })
      .expect(200);

    // Member cannot invite or remove members or update workspace
    const memberInvite = await request(app)
      .post(`/api/v1/workspaces/${wsId}/invitations`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ email: 'someone@example.com', role: 'MEMBER' });
    expect(memberInvite.status).toBe(403);

    const membersRes = await request(app)
      .get(`/api/v1/workspaces/${wsId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const members = membersRes.body.data.members as Array<{
      id: string;
      userId: string;
      role: string;
    }>;
    const ownerMember = members.find((m) => m.userId === owner.id)!;
    const adminMember = members.find((m) => m.userId === adminUser.id)!;
    const normalMember = members.find((m) => m.userId === memberUser.id)!;

    // Last Owner cannot be demoted or removed
    const demoteLastOwner = await request(app)
      .patch(`/api/v1/workspaces/${wsId}/members/${ownerMember.id}/role`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ role: 'ADMIN' });
    expect(demoteLastOwner.status).toBe(409);
    expect(demoteLastOwner.body.error.code).toBe('LAST_OWNER_PROTECTED');

    const removeLastOwner = await request(app)
      .delete(`/api/v1/workspaces/${wsId}/members/${ownerMember.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(removeLastOwner.status).toBe(409);

    // Admin cannot modify Owner or update/archive workspace
    const adminModOwner = await request(app)
      .patch(`/api/v1/workspaces/${wsId}/members/${ownerMember.id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'MEMBER' });
    expect(adminModOwner.status).toBe(403);

    const adminUpdateWs = await request(app)
      .patch(`/api/v1/workspaces/${wsId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Hacked' });
    expect(adminUpdateWs.status).toBe(403);

    // Admin can remove normal Member
    const adminRemoveMember = await request(app)
      .delete(`/api/v1/workspaces/${wsId}/members/${normalMember.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRemoveMember.status).toBe(200);

    // Owner transfers ownership to Admin
    const transferRes = await request(app)
      .post(`/api/v1/workspaces/${wsId}/ownership/transfer`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ targetUserId: adminUser.id });
    expect(transferRes.status).toBe(200);

    // New Owner (adminUser) can archive workspace; former Owner (now ADMIN) cannot
    const formerOwnerArchive = await request(app)
      .post(`/api/v1/workspaces/${wsId}/archive`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(formerOwnerArchive.status).toBe(403);

    const newOwnerArchive = await request(app)
      .post(`/api/v1/workspaces/${wsId}/archive`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(newOwnerArchive.status).toBe(200);

    // Archived workspace blocks subsequent access
    const archivedGet = await request(app)
      .get(`/api/v1/workspaces/${wsId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(archivedGet.status).toBe(403);
    expect(archivedGet.body.error.code).toBe('WORKSPACE_ARCHIVED');
    expect(adminMember.id).toBeTruthy();
  });
});
