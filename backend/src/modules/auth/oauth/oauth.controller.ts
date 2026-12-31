import type { Request, Response } from 'express';
import { env } from '../../../config/env';
import { AppError } from '../../../utils/AppError';
import { sendSuccess } from '../../../utils/apiResponse';
import { getRefreshCookieOptions } from '../auth.crypto';
import { oauthService } from './oauth.service';
import {
  OAUTH_STATE_COOKIE_NAME,
  getClearOAuthStateCookieOptions,
  getOAuthStateCookieOptions,
} from './oauth.state';
import { oauthCallbackQuerySchema } from './oauth.validation';

const SAFE_OAUTH_ERROR_CODES = new Set([
  'OAUTH_NOT_CONFIGURED',
  'OAUTH_CANCELLED',
  'OAUTH_PROVIDER_ERROR',
  'OAUTH_STATE_MISSING',
  'OAUTH_STATE_EXPIRED',
  'OAUTH_STATE_INVALID',
  'OAUTH_STATE_MISMATCH',
  'OAUTH_STATE_REUSED',
  'OAUTH_CODE_MISSING',
  'OAUTH_TOKEN_EXCHANGE_FAILED',
  'OAUTH_ID_TOKEN_MISSING',
  'OAUTH_ID_TOKEN_INVALID',
  'OAUTH_EMAIL_MISSING',
  'OAUTH_EMAIL_NOT_VERIFIED',
  'OAUTH_ACCOUNT_LINK_REQUIRED',
]);

function extractOAuthStateCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[OAUTH_STATE_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function toSafeFrontendErrorCode(err: unknown): string {
  if (err instanceof AppError && SAFE_OAUTH_ERROR_CODES.has(err.code)) {
    return err.code;
  }
  return 'OAUTH_FAILED';
}

export const oauthController = {
  async initiateGoogleLogin(_req: Request, res: Response): Promise<void> {
    const { authorizationUrl, stateCookieToken } = await oauthService.initiateGoogleLogin();

    res.cookie(OAUTH_STATE_COOKIE_NAME, stateCookieToken, getOAuthStateCookieOptions());
    res.redirect(authorizationUrl);
  },

  async handleGoogleCallback(req: Request, res: Response): Promise<void> {
    const rawStateCookie = extractOAuthStateCookie(req);
    res.clearCookie(OAUTH_STATE_COOKIE_NAME, getClearOAuthStateCookieOptions());

    try {
      const query = oauthCallbackQuerySchema.parse(req.query);
      const result = await oauthService.handleGoogleLoginCallback(query, rawStateCookie);

      res.cookie(env.REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());
      res.redirect(`${env.FRONTEND_URL}/auth/callback`);
    } catch (err) {
      const safeCode = toSafeFrontendErrorCode(err);
      res.redirect(`${env.FRONTEND_URL}/login?oauth_error=${encodeURIComponent(safeCode)}`);
    }
  },

  async initiateGoogleLink(req: Request, res: Response): Promise<Response | void> {
    const { authorizationUrl, stateCookieToken } = await oauthService.initiateGoogleLink(
      req.user!.id,
      req.user!.sessionFamilyId,
    );

    res.cookie(OAUTH_STATE_COOKIE_NAME, stateCookieToken, getOAuthStateCookieOptions());

    if (req.headers.accept?.includes('application/json')) {
      return sendSuccess(res, { authorizationUrl });
    }

    res.redirect(authorizationUrl);
  },

  async handleGoogleLinkCallback(req: Request, res: Response): Promise<Response> {
    const rawStateCookie = extractOAuthStateCookie(req);
    res.clearCookie(OAUTH_STATE_COOKIE_NAME, getClearOAuthStateCookieOptions());

    const query = oauthCallbackQuerySchema.parse(req.query);
    const result = await oauthService.handleGoogleLinkCallback(query, rawStateCookie);

    if (req.headers.accept?.includes('text/html')) {
      res.redirect(new URL('/account', env.FRONTEND_URL).href);
      return res;
    }
    return sendSuccess(res, result);
  },
};
