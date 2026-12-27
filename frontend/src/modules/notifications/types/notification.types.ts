export type NotificationType = 'WORKSPACE_INVITATION' | 'SYSTEM' | 'INCIDENT';

export interface InvitationNotificationMetadata {
  incidentId?: string;
  invitationId?: string;
  workspaceId?: string;
  workspaceName?: string;
  workspaceSlug?: string;
  inviterName?: string;
  inviterEmail?: string;
  role?: 'OWNER' | 'ADMIN' | 'MEMBER';
  status?: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED';
}

export interface NotificationItem {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  metadata: InvitationNotificationMetadata;
  invitationId: string | null;
  readAt: string | null;
  createdAt: string;
}
