import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeWorkspace } from '../../middleware/authorizeWorkspace';
import { asyncHandler } from '../../utils/asyncHandler';
import { workspacesController } from './workspaces.controller';

const workspacesRouter = Router();

workspacesRouter.use(authenticate);

workspacesRouter.post('/', asyncHandler(workspacesController.create));
workspacesRouter.get('/', asyncHandler(workspacesController.listMy));
workspacesRouter.post('/invitations/accept', asyncHandler(workspacesController.acceptInvitation));

workspacesRouter.get(
  '/:workspaceId',
  authorizeWorkspace('workspace:read'),
  asyncHandler(workspacesController.getOne),
);
workspacesRouter.patch(
  '/:workspaceId',
  authorizeWorkspace('workspace:update'),
  asyncHandler(workspacesController.update),
);
workspacesRouter.post(
  '/:workspaceId/archive',
  authorizeWorkspace('workspace:archive'),
  asyncHandler(workspacesController.archive),
);

workspacesRouter.get(
  '/:workspaceId/members',
  authorizeWorkspace('workspace:read'),
  asyncHandler(workspacesController.listMembers),
);
workspacesRouter.patch(
  '/:workspaceId/members/:memberId/role',
  authorizeWorkspace('member:change_role'),
  asyncHandler(workspacesController.changeMemberRole),
);
workspacesRouter.delete(
  '/:workspaceId/members/:memberId',
  authorizeWorkspace('member:remove'),
  asyncHandler(workspacesController.removeMember),
);
workspacesRouter.post(
  '/:workspaceId/ownership/transfer',
  authorizeWorkspace('ownership:transfer'),
  asyncHandler(workspacesController.transferOwnership),
);

workspacesRouter.get(
  '/:workspaceId/invitations',
  authorizeWorkspace('member:invite'),
  asyncHandler(workspacesController.listInvitations),
);
workspacesRouter.post(
  '/:workspaceId/invitations',
  authorizeWorkspace('member:invite'),
  asyncHandler(workspacesController.inviteMember),
);
workspacesRouter.delete(
  '/:workspaceId/invitations/:invitationId',
  authorizeWorkspace('member:invite'),
  asyncHandler(workspacesController.revokeInvitation),
);

export { workspacesRouter };
