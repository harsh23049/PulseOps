import { prisma } from '../infrastructure/database/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken } from '../modules/auth/auth.crypto';
import { AppError } from '../utils/AppError';

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    if (
      payload.sid &&
      !(await prisma.userSession.findFirst({
        where: {
          userId: payload.sub,
          sessionFamilyId: payload.sid,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      }))
    )
      throw new AppError('Session ended', 401, 'UNAUTHORIZED');
    req.user = { id: payload.sub, sessionFamilyId: payload.sid };
    next();
  } catch (err) {
    next(err);
  }
}

export const authenticateSession = [
  authenticate,
  asyncHandler(async (req, _res, next) => {
    const sid = req.user!.sessionFamilyId;
    if (!sid) throw new AppError('Session ended', 401, 'UNAUTHORIZED');
    next();
  }),
];
