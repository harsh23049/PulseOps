import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeWorkspace } from '../../middleware/authorizeWorkspace';
import { asyncHandler } from '../../utils/asyncHandler';
import { projectsController } from './projects.controller';

const projectsRouter = Router({ mergeParams: true });

projectsRouter.use(authenticate);

projectsRouter.post(
  '/',
  authorizeWorkspace('project:create'),
  asyncHandler(projectsController.create),
);
projectsRouter.get('/', authorizeWorkspace('project:read'), asyncHandler(projectsController.list));
projectsRouter.get(
  '/:projectId',
  authorizeWorkspace('project:read'),
  asyncHandler(projectsController.getOne),
);
projectsRouter.patch(
  '/:projectId',
  authorizeWorkspace('project:update'),
  asyncHandler(projectsController.update),
);
projectsRouter.post(
  '/:projectId/archive',
  authorizeWorkspace('project:archive'),
  asyncHandler(projectsController.archive),
);

projectsRouter.get(
  '/:projectId/environments',
  authorizeWorkspace('project:read'),
  asyncHandler(projectsController.listEnvironments),
);
projectsRouter.post(
  '/:projectId/environments',
  authorizeWorkspace('environment:manage'),
  asyncHandler(projectsController.createEnvironment),
);

export { projectsRouter };
