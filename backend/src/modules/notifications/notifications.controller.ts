import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import { uuidParamSchema } from '../workspaces/workspaces.validation';
import { notificationsService } from './notifications.service';
import { listNotificationsQuerySchema } from './notifications.validation';

export const notificationsController = {
  async list(req: Request, res: Response): Promise<Response> {
    const query = listNotificationsQuerySchema.parse(req.query);
    const notifications = await notificationsService.listMyNotifications({
      userId: req.user!.id,
      unreadOnly: query.unreadOnly,
      limit: query.limit,
    });
    return sendSuccess(res, { notifications });
  },

  async unreadCount(req: Request, res: Response): Promise<Response> {
    const unreadCount = await notificationsService.getUnreadCount(req.user!.id);
    return sendSuccess(res, { unreadCount });
  },

  async markRead(req: Request, res: Response): Promise<Response> {
    const id = uuidParamSchema.parse(req.params.id);
    const notification = await notificationsService.markAsRead(req.user!.id, id);
    return sendSuccess(res, { notification });
  },

  async markAllRead(req: Request, res: Response): Promise<Response> {
    const result = await notificationsService.markAllAsRead(req.user!.id);
    return sendSuccess(res, result);
  },
};
