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

/**
 * Validates Origin/Referer on cookie-authenticated endpoints to mitigate CSRF.
 * In cross-site deployments (SameSite=None), requires a matching Origin or
 * an explicit custom header (X-Requested-With) that triggers CORS preflight.
 */
export function validateCsrfOrigin(req: Request, _res: Response, next: NextFunction): void {
  const expectedOrigin = normalizeOrigin(env.CORS_ORIGIN);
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

  if (env.REFRESH_COOKIE_SAMESITE === 'none' && !req.headers['x-requested-with']) {
    next(
      new AppError(
        'Missing Origin or X-Requested-With header for cross-site cookie request',
        403,
        'CSRF_HEADER_REQUIRED',
      ),
    );
    return;
  }

  next();
}
