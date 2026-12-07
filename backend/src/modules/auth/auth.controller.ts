import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { sendSuccess } from '../../utils/apiResponse';
import { getClearRefreshCookieOptions, getRefreshCookieOptions } from './auth.crypto';
import { authService } from './auth.service';
import { loginSchema, registerSchema } from './auth.validation';

function extractRefreshTokenCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[env.REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export const authController = {
  async register(req: Request, res: Response): Promise<Response> {
    const input = registerSchema.parse(req.body);
    const result = await authService.register(input);

    res.cookie(env.REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

    return sendSuccess(
      res,
      {
        user: result.user,
        accessToken: result.accessToken,
      },
      201,
    );
  },

  async login(req: Request, res: Response): Promise<Response> {
    const input = loginSchema.parse(req.body);
    const result = await authService.login(input);

    res.cookie(env.REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

    return sendSuccess(res, {
      user: result.user,
      accessToken: result.accessToken,
    });
  },

  async refresh(req: Request, res: Response): Promise<Response> {
    const rawRefreshToken = extractRefreshTokenCookie(req);
    const result = await authService.refresh(rawRefreshToken);

    res.cookie(env.REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

    return sendSuccess(res, {
      user: result.user,
      accessToken: result.accessToken,
    });
  },

  async logout(req: Request, res: Response): Promise<Response> {
    const rawRefreshToken = extractRefreshTokenCookie(req);
    await authService.logout(rawRefreshToken);

    res.clearCookie(env.REFRESH_COOKIE_NAME, getClearRefreshCookieOptions());

    return sendSuccess(res, {
      message: 'Logged out successfully',
    });
  },

  async logoutAll(req: Request, res: Response): Promise<Response> {
    await authService.logoutAll(req.user!.id);

    res.clearCookie(env.REFRESH_COOKIE_NAME, getClearRefreshCookieOptions());

    return sendSuccess(res, {
      message: 'All sessions have been logged out',
    });
  },

  async me(req: Request, res: Response): Promise<Response> {
    const user = await authService.getMe(req.user!.id);
    return sendSuccess(res, { user });
  },
};
