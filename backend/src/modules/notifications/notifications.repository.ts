import { InvitationStatus, NotificationType, Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';

const visible: Prisma.NotificationWhereInput = {
  OR: [{ type: { not: 'INCIDENT' } }, { recipientMember: { workspace: { archivedAt: null } } }],
};
export const notificationsRepository = {
  async incident(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    entry: { id: string; incidentId: string; type: string },
    target?: string,
  ) {
    const members = await tx.workspaceMember.findMany({
      where: { workspaceId, id: target, workspace: { archivedAt: null } },
      select: { id: true, userId: true },
    });
    const rows = await tx.notification.createManyAndReturn({
      skipDuplicates: true,
      select: { id: true },
      data: members.map((m) => ({
        userId: m.userId,
        recipientMemberId: m.id,
        dispatchPending: true,
        incidentEventId: entry.id,
        type: 'INCIDENT',
        title: 'Incident ' + entry.type.toLowerCase().replaceAll('_', ' '),
        message: 'Review incident ' + entry.incidentId.slice(0, 8),
        metadata: { workspaceId, incidentId: entry.incidentId, eventType: entry.type },
      })),
    });
    return rows.map((r) => r.id);
  },
  async listForUser(params: { userId: string; unreadOnly: boolean; limit: number }) {
    return prisma.notification.findMany({
      omit: { dispatchPending: true },
      where: {
        ...visible,
        userId: params.userId,
        ...(params.unreadOnly ? { readAt: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: params.limit,
    });
  },

  async countUnreadForUser(userId: string): Promise<number> {
    return prisma.notification.count({
      where: {
        ...visible,
        userId,
        readAt: null,
      },
    });
  },

  async markReadForUser(userId: string, notificationId: string, readAt: Date) {
    const updated = await prisma.notification.updateMany({
      where: {
        id: notificationId,
        ...visible,
        userId,
        readAt: null,
      },
      data: { readAt },
    });

    if (updated.count === 0) {
      return prisma.notification.findFirst({
        omit: { dispatchPending: true },
        where: { ...visible, id: notificationId, userId },
      });
    }

    return prisma.notification.findFirst({
      omit: { dispatchPending: true },
      where: { ...visible, id: notificationId, userId },
    });
  },

  async markAllReadForUser(userId: string, readAt: Date): Promise<number> {
    const result = await prisma.notification.updateMany({
      where: {
        ...visible,
        userId,
        readAt: null,
      },
      data: { readAt },
    });
    return result.count;
  },

  async createInvitationNotification(
    tx: Prisma.TransactionClient,
    params: {
      userId: string;
      invitationId: string;
      workspaceId: string;
      workspaceName: string;
      workspaceSlug: string;
      inviterName: string;
      inviterEmail: string;
      role: string;
    },
  ) {
    return tx.notification.create({
      data: {
        userId: params.userId,
        type: NotificationType.WORKSPACE_INVITATION,
        title: `Invitation to ${params.workspaceName}`,
        message: `${params.inviterName} invited you to join ${params.workspaceName} as ${params.role}.`,
        invitationId: params.invitationId,
        metadata: {
          invitationId: params.invitationId,
          workspaceId: params.workspaceId,
          workspaceName: params.workspaceName,
          workspaceSlug: params.workspaceSlug,
          inviterName: params.inviterName,
          inviterEmail: params.inviterEmail,
          role: params.role,
          status: InvitationStatus.PENDING,
        },
      },
    });
  },

  async associatePendingInvitationsForVerifiedUser(params: {
    userId: string;
    normalizedEmail: string;
    now: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      const pendingInvitations = await tx.workspaceInvitation.findMany({
        where: {
          email: params.normalizedEmail,
          status: InvitationStatus.PENDING,
          revokedAt: null,
          acceptedAt: null,
          declinedAt: null,
          expiresAt: { gt: params.now },
          workspace: { archivedAt: null },
        },
        include: {
          workspace: { select: { id: true, name: true, slug: true } },
          invitedBy: { select: { name: true, email: true } },
        },
      });

      if (pendingInvitations.length === 0) {
        return [];
      }

      const createdNotifications = [];

      for (const inv of pendingInvitations) {
        if (inv.invitedUserId !== params.userId) {
          await tx.workspaceInvitation.update({
            where: { id: inv.id },
            data: { invitedUserId: params.userId },
          });
        }

        const existingNotif = await tx.notification.findUnique({
          where: {
            userId_invitationId_type: {
              userId: params.userId,
              invitationId: inv.id,
              type: NotificationType.WORKSPACE_INVITATION,
            },
          },
        });

        if (!existingNotif) {
          const notif = await tx.notification.create({
            data: {
              userId: params.userId,
              type: NotificationType.WORKSPACE_INVITATION,
              title: `Invitation to ${inv.workspace.name}`,
              message: `${inv.invitedBy.name} invited you to join ${inv.workspace.name} as ${inv.role}.`,
              invitationId: inv.id,
              metadata: {
                invitationId: inv.id,
                workspaceId: inv.workspace.id,
                workspaceName: inv.workspace.name,
                workspaceSlug: inv.workspace.slug,
                inviterName: inv.invitedBy.name,
                inviterEmail: inv.invitedBy.email,
                role: inv.role,
                status: InvitationStatus.PENDING,
              },
            },
          });
          createdNotifications.push(notif);
        }
      }

      return createdNotifications;
    });
  },
};
