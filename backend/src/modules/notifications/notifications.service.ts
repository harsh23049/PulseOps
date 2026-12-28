import { prisma } from '../../infrastructure/database/prisma';
import { Prisma } from '@prisma/client';
import { emitNotificationToUser, hasSockets } from '../../sockets';
import { AppError } from '../../utils/AppError';
import { notificationsRepository } from './notifications.repository';
import type { NotificationDto } from './notifications.types';

export const notificationsService = {
  async listMyNotifications(params: {
    userId: string;
    unreadOnly: boolean;
    limit: number;
  }): Promise<NotificationDto[]> {
    return notificationsRepository.listForUser(params);
  },

  async getUnreadCount(userId: string): Promise<number> {
    return notificationsRepository.countUnreadForUser(userId);
  },

  async markAsRead(userId: string, notificationId: string): Promise<NotificationDto> {
    const notification = await notificationsRepository.markReadForUser(
      userId,
      notificationId,
      new Date(),
    );

    if (!notification) {
      throw new AppError('Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    }

    return notification;
  },

  async markAllAsRead(userId: string): Promise<{ updatedCount: number }> {
    const updatedCount = await notificationsRepository.markAllReadForUser(userId, new Date());
    return { updatedCount };
  },

  async associatePendingInvitationsForUser(user: {
    id: string;
    email: string;
    emailVerified: boolean;
  }): Promise<NotificationDto[]> {
    if (!user.emailVerified) {
      return [];
    }

    try {
      const created = await notificationsRepository.associatePendingInvitationsForVerifiedUser({
        userId: user.id,
        normalizedEmail: user.email.trim().toLowerCase(),
        now: new Date(),
      });

      for (const notification of created) {
        await emitNotificationToUser(user.id, notification);
      }

      return created;
    } catch (err) {
      // If a concurrent call hits the unique constraint, treat as idempotent.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return [];
      }
      throw err;
    }
  },
};

// Workers reconcile the pending bit committed with the inbox row.
export async function deliverIncidents(ids: string[]) {
  if (!hasSockets()) return;
  for (const id of ids) {
    try {
      await dispatchNotification(id);
    } catch {
      console.warn({ event: 'notification.deferred' });
    }
  }
}
export async function dispatchNotification(id: string) {
  const row = await prisma.notification.findFirst({ where: { id, dispatchPending: true } });
  if (!row) return;
  if (!(await emitNotificationToUser(row.userId, row))) throw Error('No notification listener');
  await prisma.notification.updateMany({
    where: { id, dispatchPending: true },
    data: { dispatchPending: false },
  });
}
