import crypto from 'node:crypto';
import type { CookieOptions } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../../config/env';
import { AppError } from '../../../utils/AppError';
import type { OAuthFlowType, OAuthStatePayload } from './oauth.types';

export const OAUTH_STATE_COOKIE_NAME = 'pulseops_oauth_state';
const OAUTH_STATE_COOKIE_PATH = '/api/v1/auth/google';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

interface SignedOAuthStateClaims extends OAuthStatePayload {
  jti: string;
  type: 'oauth_state';
}

// Tracks consumed state JTIs in memory to prevent one-time-use replay even if
// a client resends the same cookie outside a standard browser redirect.
const consumedStateJtis = new Map<string, number>();

function pruneConsumedStates(nowMs: number): void {
  for (const [jti, expiresAtMs] of consumedStateJtis.entries()) {
    if (expiresAtMs <= nowMs) {
      consumedStateJtis.delete(jti);
    }
  }
}

export function getOAuthStateCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: OAUTH_STATE_COOKIE_PATH,
    maxAge: OAUTH_STATE_TTL_MS,
  };
}

export function getClearOAuthStateCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: OAUTH_STATE_COOKIE_PATH,
  };
}

export function createOAuthTransaction(params: { flow: OAuthFlowType; userId?: string }): {
  state: string;
  codeChallenge: string;
  cookieToken: string;
} {
  const state = crypto.randomBytes(32).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const jti = crypto.randomUUID();

  const claims: SignedOAuthStateClaims = {
    state,
    codeVerifier,
    flow: params.flow,
    ...(params.userId ? { userId: params.userId } : {}),
    jti,
    type: 'oauth_state',
  };

  const cookieToken = jwt.sign(claims, env.JWT_SECRET, {
    expiresIn: '10m',
    algorithm: 'HS256',
  });

  return { state, codeChallenge, cookieToken };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function consumeOAuthTransaction(params: {
  rawCookieToken: string | undefined;
  receivedState: string | undefined;
  expectedFlow: OAuthFlowType;
}): OAuthStatePayload {
  if (!params.rawCookieToken || !params.receivedState) {
    throw new AppError('OAuth state is missing', 400, 'OAUTH_STATE_MISSING');
  }

  let decoded: jwt.JwtPayload & Partial<SignedOAuthStateClaims>;
  try {
    decoded = jwt.verify(params.rawCookieToken, env.JWT_SECRET, {
      algorithms: ['HS256'],
    }) as jwt.JwtPayload & Partial<SignedOAuthStateClaims>;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError('OAuth state has expired', 401, 'OAUTH_STATE_EXPIRED');
    }
    throw new AppError('OAuth state is invalid', 401, 'OAUTH_STATE_INVALID');
  }

  if (
    decoded.type !== 'oauth_state' ||
    decoded.flow !== params.expectedFlow ||
    typeof decoded.state !== 'string' ||
    typeof decoded.codeVerifier !== 'string' ||
    typeof decoded.jti !== 'string'
  ) {
    throw new AppError('OAuth state is invalid', 401, 'OAUTH_STATE_INVALID');
  }

  if (!safeEqual(decoded.state, params.receivedState)) {
    throw new AppError('OAuth state mismatch', 401, 'OAUTH_STATE_MISMATCH');
  }

  const nowMs = Date.now();
  pruneConsumedStates(nowMs);

  if (consumedStateJtis.has(decoded.jti)) {
    throw new AppError('OAuth state has already been used', 401, 'OAUTH_STATE_REUSED');
  }

  const expMs = typeof decoded.exp === 'number' ? decoded.exp * 1000 : nowMs + OAUTH_STATE_TTL_MS;
  consumedStateJtis.set(decoded.jti, expMs);

  return {
    state: decoded.state,
    codeVerifier: decoded.codeVerifier,
    flow: decoded.flow,
    userId: decoded.userId,
  };
}
