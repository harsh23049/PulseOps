import { createAuthRateLimiter } from '../../middleware/rateLimiters';
import { settingsRouter } from '../investigations/investigation.routes';
import { authenticateSession } from '../../middleware/authenticate';
import { overview, resend } from './overview';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeWorkspace } from '../../middleware/authorizeWorkspace';
import { asyncHandler } from '../../utils/asyncHandler';
import { workspacesController } from './workspaces.controller';

const workspacesRouter = Router();
const inviteLimit = createAuthRateLimiter({
  byWorkspace: true,
  limit: 30,
  windowMs: 60000,
  message: 'Invitation limit reached',
});

workspacesRouter.use(
  '/:workspaceId/investigation-settings',
  ...authenticateSession,
  settingsRouter,
);
workspacesRouter.use(authenticate);
workspacesRouter.get('/:workspaceId/overview', authorizeWorkspace('workspace:read'), overview);
workspacesRouter.post(
  '/:workspaceId/invitations/:invitationId/resend',
  authorizeWorkspace('member:invite'),
  inviteLimit,
  resend,
);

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
  inviteLimit,
  asyncHandler(workspacesController.inviteMember),
);
workspacesRouter.delete(
  '/:workspaceId/invitations/:invitationId',
  authorizeWorkspace('member:invite'),
  asyncHandler(workspacesController.revokeInvitation),
);

export { workspacesRouter };
