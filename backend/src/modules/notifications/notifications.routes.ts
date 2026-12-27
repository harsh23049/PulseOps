import { Router } from 'express';
import { authenticateSession } from '../../middleware/authenticate';
import { asyncHandler } from '../../utils/asyncHandler';
import { notificationsController } from './notifications.controller';

const notificationsRouter = Router();

notificationsRouter.use(authenticateSession);

notificationsRouter.get('/', asyncHandler(notificationsController.list));
notificationsRouter.get('/unread-count', asyncHandler(notificationsController.unreadCount));
notificationsRouter.patch('/read-all', asyncHandler(notificationsController.markAllRead));
notificationsRouter.patch('/:id/read', asyncHandler(notificationsController.markRead));

export { notificationsRouter };
