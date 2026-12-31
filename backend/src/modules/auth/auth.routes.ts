import { account } from './account';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { validateCsrfOrigin } from '../../middleware/csrfOrigin';
import {
  loginRateLimiter,
  registerRateLimiter,
  refreshRateLimiter,
} from '../../middleware/rateLimiters';
import { asyncHandler } from '../../utils/asyncHandler';
import { authController } from './auth.controller';
import { oauthRouter } from './oauth/oauth.routes';

const authRouter = Router();

authRouter.use('/account', account);
authRouter.post('/register', registerRateLimiter, asyncHandler(authController.register));
authRouter.post('/login', loginRateLimiter, asyncHandler(authController.login));
authRouter.post(
  '/refresh',
  refreshRateLimiter,
  validateCsrfOrigin,
  asyncHandler(authController.refresh),
);
authRouter.post('/logout', validateCsrfOrigin, asyncHandler(authController.logout));
authRouter.post('/logout-all', authenticate, asyncHandler(authController.logoutAll));
authRouter.get('/me', authenticate, asyncHandler(authController.me));
authRouter.use('/google', oauthRouter);

export { authRouter };
