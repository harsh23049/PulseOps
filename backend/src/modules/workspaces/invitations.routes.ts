import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { asyncHandler } from '../../utils/asyncHandler';
import { workspacesController } from './workspaces.controller';

const invitationsRouter = Router();

invitationsRouter.use(authenticate);

invitationsRouter.post('/:id/accept', asyncHandler(workspacesController.acceptInvitationById));
invitationsRouter.post('/:id/decline', asyncHandler(workspacesController.declineInvitationById));

export { invitationsRouter };
