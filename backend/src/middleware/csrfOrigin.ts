import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { AppError } from '../utils/AppError';

function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export interface CsrfOriginOptions {
  allowedOrigin?: string;
  nodeEnv?: 'development' | 'test' | 'production';
  sameSite?: 'lax' | 'strict' | 'none';
}

/**
 * Validates Origin (or Referer when Origin is absent) on cookie-authenticated
 * endpoints. In production and SameSite=None deployments, missing both Origin
 * and Referer is rejected rather than allowing header-based bypasses.
 */
export function createCsrfOriginMiddleware(options: CsrfOriginOptions = {}) {
  const allowedOrigin = options.allowedOrigin ?? env.CORS_ORIGIN;
  const nodeEnv = options.nodeEnv ?? env.NODE_ENV;
  const sameSite = options.sameSite ?? env.REFRESH_COOKIE_SAMESITE;
  const expectedOrigin = normalizeOrigin(allowedOrigin);

  return (req: Request, _res: Response, next: NextFunction): void => {
    const originHeader = req.headers.origin;
    const refererHeader = req.headers.referer;

    if (typeof originHeader === 'string') {
      if (normalizeOrigin(originHeader) !== expectedOrigin) {
        next(new AppError('Invalid request origin', 403, 'CSRF_ORIGIN_MISMATCH'));
        return;
      }
      next();
      return;
    }

    if (typeof refererHeader === 'string') {
      if (normalizeOrigin(refererHeader) !== expectedOrigin) {
        next(new AppError('Invalid request referer', 403, 'CSRF_ORIGIN_MISMATCH'));
        return;
      }
      next();
      return;
    }

    if (nodeEnv === 'production' || sameSite === 'none') {
      next(
        new AppError(
          'Origin or Referer header is required for cookie-authenticated requests',
          403,
          'CSRF_ORIGIN_REQUIRED',
        ),
      );
      return;
    }

    next();
  };
}

export const validateCsrfOrigin = createCsrfOriginMiddleware();
