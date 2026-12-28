import crypto from 'node:crypto';
import { InvitationStatus, Prisma, WorkspaceRole } from '@prisma/client';
import { env } from '../../config/env';
import { emitNotificationToUser } from '../../sockets';
import { AppError } from '../../utils/AppError';
import { getPermissionsForRole } from './workspaces.rbac';
import { workspacesRepository } from './workspaces.repository';
import type {
  WorkspaceInvitationDto,
  WorkspaceMemberDto,
  WorkspaceSummary,
} from './workspaces.types';
import { slugSchema } from './workspaces.validation';

const INVITATION_TTL_DAYS = 7;

function generateSlugFromName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 88);

  const suffix = crypto.randomBytes(3).toString('hex');
  const candidate = base.length >= 2 ? `${base}-${suffix}` : `ws-${suffix}`;
  return slugSchema.parse(candidate);
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function toWorkspaceSummary(
  workspace: { id: string; name: string; slug: string; createdAt: Date; updatedAt: Date },
  role: WorkspaceRole,
): WorkspaceSummary {
  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
    currentUserRole: role,
    permissions: getPermissionsForRole(role),
  };
}

export const workspacesService = {
  async createWorkspace(
    userId: string,
    input: { name: string; slug?: string },
  ): Promise<WorkspaceSummary> {
    const slug = input.slug ? slugSchema.parse(input.slug) : generateSlugFromName(input.name);

    try {
      const { workspace, membership } = await workspacesRepository.createWorkspaceWithOwner({
        name: input.name.trim(),
        slug,
        ownerUserId: userId,
      });

      return toWorkspaceSummary(workspace, membership.role);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(
          'A workspace with this slug already exists',
          409,
          'WORKSPACE_SLUG_EXISTS',
        );
      }
      throw err;
    }
  },

  async listMyWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
    const memberships = await workspacesRepository.findWorkspacesForUser(userId);
    return memberships.map((m) => toWorkspaceSummary(m.workspace, m.role));
  },

  async getWorkspace(workspaceId: string, role: WorkspaceRole): Promise<WorkspaceSummary> {
    const workspace = await workspacesRepository.findWorkspaceById(workspaceId);
    if (!workspace || workspace.archivedAt !== null) {
      throw new AppError('Workspace not found', 404, 'WORKSPACE_NOT_FOUND');
    }

    return toWorkspaceSummary(workspace, role);
  },

  async updateWorkspace(
    workspaceId: string,
    role: WorkspaceRole,
    input: { name?: string; slug?: string },
  ): Promise<WorkspaceSummary> {
    const updateData: { name?: string; slug?: string } = {};
    if (input.name !== undefined) {
      updateData.name = input.name.trim();
    }
    if (input.slug !== undefined) {
      updateData.slug = slugSchema.parse(input.slug);
    }

    try {
      const updated = await workspacesRepository.updateWorkspace(workspaceId, updateData);
      return toWorkspaceSummary(updated, role);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(
          'A workspace with this slug already exists',
          409,
          'WORKSPACE_SLUG_EXISTS',
        );
      }
      throw err;
    }
  },

  async archiveWorkspace(workspaceId: string): Promise<{ archived: true; workspaceId: string }> {
    await workspacesRepository.archiveWorkspace(workspaceId, new Date());
    return { archived: true, workspaceId };
  },

  async listMembers(workspaceId: string): Promise<WorkspaceMemberDto[]> {
    const members = await workspacesRepository.listMembers(workspaceId);
    return members.map((m) => ({
      id: m.id,
      userId: m.userId,
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      joinedAt: m.joinedAt,
    }));
  },

  async changeMemberRole(params: {
    workspaceId: string;
    actorRole: WorkspaceRole;
    memberId: string;
    newRole: WorkspaceRole;
  }): Promise<WorkspaceMemberDto> {
    if (params.newRole === WorkspaceRole.OWNER) {
      throw new AppError(
        'Use ownership transfer to assign the OWNER role',
        400,
        'USE_OWNERSHIP_TRANSFER',
      );
    }

    const target = await workspacesRepository.findMemberById(params.workspaceId, params.memberId);
    if (!target) {
      throw new AppError('Workspace member not found', 404, 'MEMBER_NOT_FOUND');
    }

    if (params.actorRole === WorkspaceRole.ADMIN) {
      if (target.role === WorkspaceRole.OWNER || target.role === WorkspaceRole.ADMIN) {
        throw new AppError(
          'Admins cannot modify Owner or Admin roles',
          403,
          'INSUFFICIENT_PERMISSIONS',
        );
      }
    }

    try {
      const updated = await workspacesRepository.updateMemberRoleTransactional({
        workspaceId: params.workspaceId,
        memberId: params.memberId,
        newRole: params.newRole,
      });

      if (!updated) {
        throw new AppError('Workspace member not found', 404, 'MEMBER_NOT_FOUND');
      }

      return {
        id: updated.id,
        userId: updated.userId,
        name: updated.user.name,
        email: updated.user.email,
        role: updated.role,
        joinedAt: updated.joinedAt,
      };
    } catch (err) {
      if (err instanceof Error && err.message === 'LAST_OWNER_PROTECTED') {
        throw new AppError(
          'Cannot demote the last Owner of a workspace',
          409,
          'LAST_OWNER_PROTECTED',
        );
      }
      throw err;
    }
  },

  async removeMember(params: {
    workspaceId: string;
    actorRole: WorkspaceRole;
    memberId: string;
  }): Promise<{ removed: true; memberId: string }> {
    const target = await workspacesRepository.findMemberById(params.workspaceId, params.memberId);
    if (!target) {
      throw new AppError('Workspace member not found', 404, 'MEMBER_NOT_FOUND');
    }

    if (params.actorRole === WorkspaceRole.ADMIN) {
      if (target.role === WorkspaceRole.OWNER || target.role === WorkspaceRole.ADMIN) {
        throw new AppError(
          'Admins cannot remove an Owner or another Admin',
          403,
          'INSUFFICIENT_PERMISSIONS',
        );
      }
    }

    try {
      const removed = await workspacesRepository.removeMemberTransactional({
        workspaceId: params.workspaceId,
        memberId: params.memberId,
      });

      if (!removed) {
        throw new AppError('Workspace member not found', 404, 'MEMBER_NOT_FOUND');
      }

      return { removed: true, memberId: params.memberId };
    } catch (err) {
      if (err instanceof Error && err.message === 'LAST_OWNER_PROTECTED') {
        throw new AppError(
          'Cannot remove the last Owner of a workspace',
          409,
          'LAST_OWNER_PROTECTED',
        );
      }
      throw err;
    }
  },

  async transferOwnership(params: {
    workspaceId: string;
    currentOwnerUserId: string;
    targetUserId: string;
  }): Promise<{ transferred: true; newOwnerUserId: string }> {
    if (params.currentOwnerUserId === params.targetUserId) {
      throw new AppError(
        'Cannot transfer ownership to yourself',
        400,
        'INVALID_OWNERSHIP_TRANSFER',
      );
    }

    try {
      await workspacesRepository.transferOwnershipTransactional(params);
      return { transferred: true, newOwnerUserId: params.targetUserId };
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_WORKSPACE_OWNER') {
        throw new AppError('Only the workspace Owner can transfer ownership', 403, 'FORBIDDEN');
      }
      if (err instanceof Error && err.message === 'TARGET_NOT_MEMBER') {
        throw new AppError(
          'Target user must be an existing member of the workspace',
          404,
          'MEMBER_NOT_FOUND',
        );
      }
      throw err;
    }
  },

  async inviteMember(params: {
    workspaceId: string;
    actorUserId: string;
    actorRole: WorkspaceRole;
    email: string;
    role: WorkspaceRole;
  }): Promise<{ invitation: WorkspaceInvitationDto; devInviteToken?: string }> {
    if (params.role === WorkspaceRole.OWNER) {
      throw new AppError('Cannot invite a user directly as OWNER', 400, 'INVALID_INVITATION_ROLE');
    }

    if (params.actorRole === WorkspaceRole.ADMIN && params.role !== WorkspaceRole.MEMBER) {
      throw new AppError('Admins can only invite normal Members', 403, 'INSUFFICIENT_PERMISSIONS');
    }

    const normalizedEmail = params.email.trim().toLowerCase();
    const existingMember = await workspacesRepository.findMemberByEmail(
      params.workspaceId,
      normalizedEmail,
    );
    if (existingMember) {
      throw new AppError(
        'User is already a member of this workspace',
        409,
        'ALREADY_WORKSPACE_MEMBER',
      );
    }

    const now = new Date();
    const pending = await workspacesRepository.findPendingInvitationByEmail(
      params.workspaceId,
      normalizedEmail,
      now,
    );
    if (pending) {
      throw new AppError(
        'An active invitation already exists for this email',
        409,
        'INVITATION_ALREADY_PENDING',
      );
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);

    const { invitation: created, notification } =
      await workspacesRepository.createInvitationWithOptionalNotification({
        workspaceId: params.workspaceId,
        email: normalizedEmail,
        role: params.role,
        tokenHash,
        invitedById: params.actorUserId,
        expiresAt,
      });

    if (notification) {
      await emitNotificationToUser(notification.userId, notification);
    }

    const invitation: WorkspaceInvitationDto = {
      id: created.id,
      workspaceId: created.workspaceId,
      email: created.email,
      role: created.role,
      expiresAt: created.expiresAt,
      acceptedAt: created.acceptedAt,
      revokedAt: created.revokedAt,
      createdAt: created.createdAt,
      invitedBy: created.invitedBy,
    };

    return {
      invitation,
      ...(env.NODE_ENV !== 'production' ? { devInviteToken: rawToken } : {}),
    };
  },

  async listPendingInvitations(workspaceId: string): Promise<WorkspaceInvitationDto[]> {
    const items = await workspacesRepository.listPendingInvitations(workspaceId, new Date());
    return items.map((item) => ({
      id: item.id,
      workspaceId: item.workspaceId,
      email: item.email,
      role: item.role,
      expiresAt: item.expiresAt,
      acceptedAt: item.acceptedAt,
      revokedAt: item.revokedAt,
      createdAt: item.createdAt,
      invitedBy: item.invitedBy,
    }));
  },

  async revokeInvitation(
    workspaceId: string,
    invitationId: string,
  ): Promise<{ revoked: true; invitationId: string }> {
    const result = await workspacesRepository.revokeInvitation(
      workspaceId,
      invitationId,
      new Date(),
    );
    if (result.count === 0) {
      throw new AppError('Pending invitation not found', 404, 'INVITATION_NOT_FOUND');
    }
    return { revoked: true, invitationId };
  },

  async acceptInvitation(userId: string, rawToken: string): Promise<WorkspaceSummary> {
    const tokenHash = hashToken(rawToken);
    const invitation = await workspacesRepository.findInvitationByTokenHash(tokenHash);

    if (!invitation) {
      throw new AppError('Invalid invitation token', 404, 'INVITATION_NOT_FOUND');
    }

    return this.finalizeAcceptInvitation(userId, invitation);
  },

  async acceptInvitationById(userId: string, invitationId: string): Promise<WorkspaceSummary> {
    const invitation = await workspacesRepository.findInvitationById(invitationId);
    if (!invitation) {
      throw new AppError('Invitation not found', 404, 'INVITATION_NOT_FOUND');
    }

    return this.finalizeAcceptInvitation(userId, invitation);
  },

  async finalizeAcceptInvitation(
    userId: string,
    invitation: NonNullable<Awaited<ReturnType<typeof workspacesRepository.findInvitationById>>>,
  ): Promise<WorkspaceSummary> {
    if (invitation.workspace.archivedAt !== null) {
      throw new AppError('Workspace has been archived', 403, 'WORKSPACE_ARCHIVED');
    }

    const now = new Date();
    if (invitation.status === InvitationStatus.REVOKED || invitation.revokedAt !== null) {
      throw new AppError('Invitation has been revoked', 400, 'INVITATION_REVOKED');
    }

    if (invitation.status === InvitationStatus.DECLINED || invitation.declinedAt !== null) {
      throw new AppError('Invitation has been declined', 400, 'INVITATION_DECLINED');
    }

    if (invitation.status === InvitationStatus.ACCEPTED || invitation.acceptedAt !== null) {
      throw new AppError(
        'Invitation has already been accepted',
        409,
        'INVITATION_ALREADY_ACCEPTED',
      );
    }

    if (invitation.expiresAt <= now) {
      throw new AppError('Invitation has expired', 400, 'INVITATION_EXPIRED');
    }

    const user = await workspacesRepository.findUserById(userId);
    if (!user) {
      throw new AppError('Authenticated user not found', 404, 'USER_NOT_FOUND');
    }

    if (!user.emailVerified) {
      throw new AppError(
        'Your email address must be verified before accepting an invitation',
        403,
        'EMAIL_NOT_VERIFIED',
      );
    }

    if (user.email.trim().toLowerCase() !== invitation.email.trim().toLowerCase()) {
      throw new AppError(
        'This invitation was issued for a different email address',
        403,
        'INVITATION_EMAIL_MISMATCH',
      );
    }

    if (invitation.invitedUserId !== null && invitation.invitedUserId !== user.id) {
      throw new AppError(
        'This invitation belongs to another user',
        403,
        'INVITATION_EMAIL_MISMATCH',
      );
    }

    const existingMember = await workspacesRepository.findMemberByUserId(
      invitation.workspaceId,
      user.id,
    );
    if (existingMember) {
      throw new AppError(
        'You are already a member of this workspace',
        409,
        'ALREADY_WORKSPACE_MEMBER',
      );
    }

    try {
      const membership = await workspacesRepository.acceptInvitationTransactional({
        invitationId: invitation.id,
        workspaceId: invitation.workspaceId,
        userId: user.id,
        role: invitation.role,
        now,
      });

      return toWorkspaceSummary(invitation.workspace, membership.role);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(
          'You are already a member of this workspace',
          409,
          'ALREADY_WORKSPACE_MEMBER',
        );
      }
      if (err instanceof Error && err.message === 'INVITATION_NO_LONGER_VALID') {
        throw new AppError('Invitation is no longer valid', 409, 'INVITATION_ALREADY_ACCEPTED');
      }
      throw err;
    }
  },

  async declineInvitationById(
    userId: string,
    invitationId: string,
  ): Promise<{ declined: true; invitationId: string }> {
    const invitation = await workspacesRepository.findInvitationById(invitationId);
    if (!invitation) {
      throw new AppError('Invitation not found', 404, 'INVITATION_NOT_FOUND');
    }

    const user = await workspacesRepository.findUserById(userId);
    if (!user) {
      throw new AppError('Authenticated user not found', 404, 'USER_NOT_FOUND');
    }

    if (user.email.trim().toLowerCase() !== invitation.email.trim().toLowerCase()) {
      throw new AppError(
        'This invitation was issued for a different email address',
        403,
        'INVITATION_EMAIL_MISMATCH',
      );
    }

    if (invitation.invitedUserId !== null && invitation.invitedUserId !== user.id) {
      throw new AppError(
        'This invitation belongs to another user',
        403,
        'INVITATION_EMAIL_MISMATCH',
      );
    }

    const now = new Date();
    if (invitation.status === InvitationStatus.REVOKED || invitation.revokedAt !== null) {
      throw new AppError('Invitation has been revoked', 400, 'INVITATION_REVOKED');
    }
    if (invitation.status === InvitationStatus.ACCEPTED || invitation.acceptedAt !== null) {
      throw new AppError(
        'Invitation has already been accepted',
        409,
        'INVITATION_ALREADY_ACCEPTED',
      );
    }
    if (invitation.status === InvitationStatus.DECLINED || invitation.declinedAt !== null) {
      throw new AppError(
        'Invitation has already been declined',
        409,
        'INVITATION_ALREADY_DECLINED',
      );
    }
    if (invitation.expiresAt <= now) {
      throw new AppError('Invitation has expired', 400, 'INVITATION_EXPIRED');
    }

    try {
      await workspacesRepository.declineInvitationTransactional({
        invitationId: invitation.id,
        userId: user.id,
        now,
      });
      return { declined: true, invitationId: invitation.id };
    } catch (err) {
      if (err instanceof Error && err.message === 'INVITATION_NO_LONGER_VALID') {
        throw new AppError('Invitation is no longer valid', 409, 'INVITATION_ALREADY_CONSUMED');
      }
      throw err;
    }
  },
};
