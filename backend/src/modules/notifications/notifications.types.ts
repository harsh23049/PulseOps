import type { NotificationType, Prisma } from '@prisma/client';

export interface NotificationDto {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  metadata: Prisma.JsonValue;
  invitationId: string | null;
  readAt: Date | null;
  createdAt: Date;
}
