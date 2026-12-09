import { apiClient } from '../../../lib/axios';
import type { ApiSuccessEnvelope } from '../../auth/types/auth.types';
import type { WorkspaceSummary } from '../../workspaces/types/workspace.types';
import type { NotificationItem } from '../types/notification.types';

export const notificationsApi = {
  async list(unreadOnly = false): Promise<NotificationItem[]> {
    const res = await apiClient.get<ApiSuccessEnvelope<{ notifications: NotificationItem[] }>>(
      '/notifications',
      { params: { unreadOnly: unreadOnly ? 'true' : 'false' } },
    );
    return res.data.data.notifications;
  },

  async getUnreadCount(): Promise<number> {
    const res = await apiClient.get<ApiSuccessEnvelope<{ unreadCount: number }>>(
      '/notifications/unread-count',
    );
    return res.data.data.unreadCount;
  },

  async markAsRead(notificationId: string): Promise<NotificationItem> {
    const res = await apiClient.patch<ApiSuccessEnvelope<{ notification: NotificationItem }>>(
      `/notifications/${notificationId}/read`,
    );
    return res.data.data.notification;
  },

  async markAllAsRead(): Promise<number> {
    const res =
      await apiClient.patch<ApiSuccessEnvelope<{ updatedCount: number }>>(
        '/notifications/read-all',
      );
    return res.data.data.updatedCount;
  },

  async acceptInvitation(invitationId: string): Promise<WorkspaceSummary> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ workspace: WorkspaceSummary }>>(
      `/invitations/${invitationId}/accept`,
    );
    return res.data.data.workspace;
  },

  async declineInvitation(invitationId: string): Promise<void> {
    await apiClient.post(`/invitations/${invitationId}/decline`);
  },
};
