import crypto from 'node:crypto';
import { Prisma, type User } from '@prisma/client';
import { disconnectSessionSockets, disconnectUserSockets } from '../../sockets';
import { AppError } from '../../utils/AppError';
import { notificationsService } from '../notifications/notifications.service';
import {
  generateAccessToken,
  generateRefreshToken,
  getRefreshTokenExpiresAt,
  hashPassword,
  hashRefreshToken,
  verifyPassword,
} from './auth.crypto';
import { authRepository } from './auth.repository';
import type { AuthResult, SafeUser } from './auth.types';
import type { LoginInput, RegisterInput } from './auth.validation';

export function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export const authService = {
  async createSessionForUser(user: User): Promise<AuthResult> {
    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const sessionFamilyId = crypto.randomUUID();
    const expiresAt = getRefreshTokenExpiresAt();

    await authRepository.createSession({
      expectedHash: user.passwordHash,
      userId: user.id,
      sessionFamilyId,
      refreshTokenHash,
      expiresAt,
    });

    const accessToken = generateAccessToken(user.id, sessionFamilyId);

    return {
      user: toSafeUser(user),
      accessToken,
      refreshToken,
    };
  },
  async register(input: RegisterInput): Promise<AuthResult> {
    const email = input.email.trim().toLowerCase();
    const existing = await authRepository.findUserByEmail(email);

    if (existing) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_ALREADY_EXISTS');
    }

    const passwordHash = await hashPassword(input.password);
    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const sessionFamilyId = crypto.randomUUID();
    const expiresAt = getRefreshTokenExpiresAt();

    let user: User;
    try {
      user = await authRepository.createUserWithSession({
        name: input.name.trim(),
        email,
        passwordHash,
        sessionFamilyId,
        refreshTokenHash,
        expiresAt,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(
          'An account with this email already exists',
          409,
          'EMAIL_ALREADY_EXISTS',
        );
      }
      throw err;
    }

    const accessToken = generateAccessToken(user.id, sessionFamilyId);

    return {
      user: toSafeUser(user),
      accessToken,
      refreshToken,
    };
  },

  async login(input: LoginInput): Promise<AuthResult> {
    const email = input.email.trim().toLowerCase();
    const user = await authRepository.findUserByEmail(email);

    // Google-only accounts have passwordHash === null and must not log in with password.
    if (!user || !user.passwordHash) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const isValid = await verifyPassword(input.password, user.passwordHash);
    if (!isValid) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    await notificationsService.associatePendingInvitationsForUser(user);
    return authService.createSessionForUser(user);
  },

  async refresh(rawRefreshToken: string | undefined): Promise<AuthResult> {
    if (!rawRefreshToken) {
      throw new AppError('Refresh token is missing', 401, 'MISSING_REFRESH_TOKEN');
    }

    const refreshTokenHash = hashRefreshToken(rawRefreshToken);
    const session = await authRepository.findSessionByTokenHash(refreshTokenHash);

    if (!session) {
      throw new AppError('Invalid refresh token', 401, 'INVALID_REFRESH_TOKEN');
    }

    const now = new Date();

    if (session.revokedAt !== null) {
      // Only rotated tokens have rotatedAt set; ordinary logout leaves rotatedAt null.
      if (session.rotatedAt !== null) {
        await authRepository.revokeSessionFamily(session.sessionFamilyId, now);
        disconnectSessionSockets(session.sessionFamilyId);
        throw new AppError(
          'Refresh token reuse detected. Session family has been revoked.',
          401,
          'REFRESH_TOKEN_REUSED',
        );
      }
      throw new AppError('Session has been revoked', 401, 'SESSION_REVOKED');
    }

    if (session.expiresAt <= now) {
      throw new AppError('Refresh token has expired', 401, 'REFRESH_TOKEN_EXPIRED');
    }

    const newRefreshToken = generateRefreshToken();
    const newRefreshTokenHash = hashRefreshToken(newRefreshToken);
    const newExpiresAt = getRefreshTokenExpiresAt(now);

    const rotatedSession = await authRepository.rotateSessionAtomically({
      sessionId: session.id,
      userId: session.userId,
      sessionFamilyId: session.sessionFamilyId,
      newRefreshTokenHash,
      newExpiresAt,
      now,
    });

    if (!rotatedSession) {
      throw new AppError('Refresh token is no longer valid', 401, 'CONCURRENT_REFRESH_CONFLICT');
    }

    const accessToken = generateAccessToken(session.userId, session.sessionFamilyId);

    return {
      user: toSafeUser(session.user),
      accessToken,
      refreshToken: newRefreshToken,
    };
  },

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    const refreshTokenHash = hashRefreshToken(rawRefreshToken);
    const sessionFamilyId = await authRepository.revokeSessionByTokenHash(
      refreshTokenHash,
      new Date(),
    );
    if (sessionFamilyId) {
      disconnectSessionSockets(sessionFamilyId);
    }
  },

  async logoutAll(userId: string): Promise<void> {
    await authRepository.revokeAllUserSessions(userId, new Date());
    disconnectUserSockets(userId);
  },

  async getMe(userId: string): Promise<SafeUser> {
    const user = await authRepository.findUserById(userId);
    if (!user) {
      throw new AppError('Authenticated user not found', 404, 'USER_NOT_FOUND');
    }
    return toSafeUser(user);
  },
};
