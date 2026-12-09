import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { CookieOptions } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';
import type { AccessTokenPayload } from './auth.types';

const BCRYPT_ROUNDS = env.NODE_ENV === 'test' ? 6 : 10;
const REFRESH_COOKIE_PATH = '/api/v1/auth';

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function generateAccessToken(userId: string, sessionFamilyId?: string): string {
  const payload: { type: 'access'; sid?: string } = { type: 'access' };
  if (sessionFamilyId) {
    payload.sid = sessionFamilyId;
  }

  return jwt.sign(payload, env.JWT_SECRET, {
    subject: userId,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
    }) as jwt.JwtPayload;

    if (!decoded.sub || decoded.type !== 'access') {
      throw new AppError('Invalid access token', 401, 'INVALID_ACCESS_TOKEN');
    }

    return {
      sub: decoded.sub,
      type: 'access',
      ...(typeof decoded.sid === 'string' && decoded.sid.length > 0 ? { sid: decoded.sid } : {}),
      iat: decoded.iat,
      exp: decoded.exp,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError('Access token has expired', 401, 'ACCESS_TOKEN_EXPIRED');
    }
    throw new AppError('Invalid access token', 401, 'INVALID_ACCESS_TOKEN');
  }
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function getRefreshTokenExpiresAt(now = new Date()): Date {
  return new Date(now.getTime() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export function getRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.REFRESH_COOKIE_SAMESITE,
    path: REFRESH_COOKIE_PATH,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  };
}

export function getClearRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.REFRESH_COOKIE_SAMESITE,
    path: REFRESH_COOKIE_PATH,
  };
}
