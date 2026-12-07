import { Router } from 'express';
import { authenticate } from '../../../middleware/authenticate';
import { oauthRateLimiter } from '../../../middleware/rateLimiters';
import { asyncHandler } from '../../../utils/asyncHandler';
import { oauthController } from './oauth.controller';

const oauthRouter = Router();

oauthRouter.get('/', oauthRateLimiter, asyncHandler(oauthController.initiateGoogleLogin));
oauthRouter.get('/callback', oauthRateLimiter, asyncHandler(oauthController.handleGoogleCallback));
oauthRouter.get(
  '/link',
  oauthRateLimiter,
  authenticate,
  asyncHandler(oauthController.initiateGoogleLink),
);
oauthRouter.get(
  '/link/callback',
  oauthRateLimiter,
  asyncHandler(oauthController.handleGoogleLinkCallback),
);

export { oauthRouter };
