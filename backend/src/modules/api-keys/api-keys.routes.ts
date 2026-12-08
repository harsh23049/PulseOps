import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeWorkspace } from '../../middleware/authorizeWorkspace';
import { asyncHandler } from '../../utils/asyncHandler';
import { apiKeysController } from './api-keys.controller';

const apiKeysRouter = Router({ mergeParams: true });

apiKeysRouter.use(authenticate, authorizeWorkspace('api_key:manage'));

apiKeysRouter.get('/', asyncHandler(apiKeysController.list));
apiKeysRouter.post('/', asyncHandler(apiKeysController.create));
apiKeysRouter.post('/:keyId/revoke', asyncHandler(apiKeysController.revoke));
apiKeysRouter.post('/:keyId/rotate', asyncHandler(apiKeysController.rotate));

export { apiKeysRouter };
