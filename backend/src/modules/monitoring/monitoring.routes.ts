import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeWorkspace } from '../../middleware/authorizeWorkspace';
import { asyncHandler } from '../../utils/asyncHandler';
import { monitoringController } from './monitoring.controller';

const router = Router({ mergeParams: true });

router.use(authenticate, authorizeWorkspace('project:read'));

router.get('/overview', asyncHandler(monitoringController.overview));
router.get('/endpoints', asyncHandler(monitoringController.endpoints));
router.get('/errors', asyncHandler(monitoringController.errors));

export const monitoringRouter = router;
