import { WorkspaceRole, type Workspace, type WorkspaceMember } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';

export const workspacesRepository = {
  async createWorkspaceWithOwner(params: {
    name: string;
    slug: string;
    ownerUserId: string;
  }): Promise<{ workspace: Workspace; membership: WorkspaceMember }> {
    return prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: {
          name: params.name,
          slug: params.slug,
        },
      });

      const membership = await tx.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          userId: params.ownerUserId,
          role: WorkspaceRole.OWNER,
        },
      });

      return { workspace, membership };
    });
  },

  async findWorkspacesForUser(userId: string) {
    return prisma.workspaceMember.findMany({
      where: {
        userId,
        workspace: {
          archivedAt: null,
        },
      },
      include: {
        workspace: true,
      },
      orderBy: {
        workspace: { createdAt: 'asc' },
      },
    });
  },

  async findWorkspaceById(workspaceId: string) {
    return prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
  },

  async updateWorkspace(workspaceId: string, data: { name?: string; slug?: string }) {
    return prisma.workspace.update({
      where: { id: workspaceId },
      data,
    });
  },

  async archiveWorkspace(workspaceId: string, archivedAt: Date) {
    return prisma.workspace.update({
      where: { id: workspaceId },
      data: { archivedAt },
    });
  },

  async listMembers(workspaceId: string) {
    return prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    });
  },

  async findMemberById(workspaceId: string, memberId: string) {
    return prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      include: {
        user: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  },

  async findMemberByUserId(workspaceId: string, userId: string) {
    return prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
    });
  },

  async findMemberByEmail(workspaceId: string, email: string) {
    return prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        user: { email },
      },
    });
  },

  async countOwners(workspaceId: string): Promise<number> {
    return prisma.workspaceMember.count({
      where: {
        workspaceId,
        role: WorkspaceRole.OWNER,
      },
    });
  },

  async updateMemberRoleTransactional(params: {
    workspaceId: string;
    memberId: string;
    newRole: WorkspaceRole;
  }) {
    return prisma.$transaction(async (tx) => {
      const target = await tx.workspaceMember.findFirst({
        where: { id: params.memberId, workspaceId: params.workspaceId },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      });

      if (!target) {
        return null;
      }

      if (target.role === WorkspaceRole.OWNER && params.newRole !== WorkspaceRole.OWNER) {
        const ownerCount = await tx.workspaceMember.count({
          where: { workspaceId: params.workspaceId, role: WorkspaceRole.OWNER },
        });
        if (ownerCount <= 1) {
          throw new Error('LAST_OWNER_PROTECTED');
        }
      }

      return tx.workspaceMember.update({
        where: { id: target.id },
        data: { role: params.newRole },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      });
    });
  },

  async removeMemberTransactional(params: { workspaceId: string; memberId: string }) {
    return prisma.$transaction(async (tx) => {
      const target = await tx.workspaceMember.findFirst({
        where: { id: params.memberId, workspaceId: params.workspaceId },
      });

      if (!target) {
        return null;
      }

      if (target.role === WorkspaceRole.OWNER) {
        const ownerCount = await tx.workspaceMember.count({
          where: { workspaceId: params.workspaceId, role: WorkspaceRole.OWNER },
        });
        if (ownerCount <= 1) {
          throw new Error('LAST_OWNER_PROTECTED');
        }
      }

      await tx.workspaceMember.delete({
        where: { id: target.id },
      });

      return target;
    });
  },

  async transferOwnershipTransactional(params: {
    workspaceId: string;
    currentOwnerUserId: string;
    targetUserId: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const currentOwner = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: params.workspaceId,
            userId: params.currentOwnerUserId,
          },
        },
      });

      if (!currentOwner || currentOwner.role !== WorkspaceRole.OWNER) {
        throw new Error('NOT_WORKSPACE_OWNER');
      }

      const targetMember = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: params.workspaceId,
            userId: params.targetUserId,
          },
        },
      });

      if (!targetMember) {
        throw new Error('TARGET_NOT_MEMBER');
      }

      await tx.workspaceMember.update({
        where: { id: targetMember.id },
        data: { role: WorkspaceRole.OWNER },
      });

      await tx.workspaceMember.update({
        where: { id: currentOwner.id },
        data: { role: WorkspaceRole.ADMIN },
      });
    });
  },

  async findPendingInvitationByEmail(workspaceId: string, email: string, now: Date) {
    return prisma.workspaceInvitation.findFirst({
      where: {
        workspaceId,
        email,
        revokedAt: null,
        acceptedAt: null,
        expiresAt: { gt: now },
      },
    });
  },

  async listPendingInvitations(workspaceId: string, now: Date) {
    return prisma.workspaceInvitation.findMany({
      where: {
        workspaceId,
        revokedAt: null,
        acceptedAt: null,
        expiresAt: { gt: now },
      },
      include: {
        invitedBy: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  },

  async createInvitation(params: {
    workspaceId: string;
    email: string;
    role: WorkspaceRole;
    tokenHash: string;
    invitedById: string;
    expiresAt: Date;
  }) {
    return prisma.workspaceInvitation.create({
      data: params,
      include: {
        invitedBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  },

  async revokeInvitation(workspaceId: string, invitationId: string, now: Date) {
    return prisma.workspaceInvitation.updateMany({
      where: {
        id: invitationId,
        workspaceId,
        revokedAt: null,
        acceptedAt: null,
      },
      data: { revokedAt: now },
    });
  },

  async findInvitationByTokenHash(tokenHash: string) {
    return prisma.workspaceInvitation.findUnique({
      where: { tokenHash },
      include: {
        workspace: true,
      },
    });
  },

  async findUserById(userId: string) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, emailVerified: true, name: true },
    });
  },

  async acceptInvitationTransactional(params: {
    invitationId: string;
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
    now: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.workspaceInvitation.updateMany({
        where: {
          id: params.invitationId,
          revokedAt: null,
          acceptedAt: null,
          expiresAt: { gt: params.now },
        },
        data: { acceptedAt: params.now },
      });

      if (updated.count !== 1) {
        throw new Error('INVITATION_NO_LONGER_VALID');
      }

      return tx.workspaceMember.create({
        data: {
          workspaceId: params.workspaceId,
          userId: params.userId,
          role: params.role,
        },
      });
    });
  },
};
