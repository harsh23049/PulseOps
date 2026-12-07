import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { validateCsrfOrigin } from '../../middleware/csrfOrigin';
import { asyncHandler } from '../../utils/asyncHandler';
import { authController } from './auth.controller';

const authRouter = Router();

authRouter.post('/register', asyncHandler(authController.register));
authRouter.post('/login', asyncHandler(authController.login));
authRouter.post('/refresh', validateCsrfOrigin, asyncHandler(authController.refresh));
authRouter.post('/logout', validateCsrfOrigin, asyncHandler(authController.logout));
authRouter.post('/logout-all', authenticate, asyncHandler(authController.logoutAll));
authRouter.get('/me', authenticate, asyncHandler(authController.me));

export { authRouter };
