import { AppError } from '../../utils/AppError';
import { available } from '../mail/delivery';
import type { User, UserSession } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';

export type SessionWithUser = UserSession & { user: User };

export const authRepository = {
  async findUserByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { email } });
  },

  async findUserById(id: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { id } });
  },

  async createUserWithSession(params: {
    name: string;
    email: string;
    passwordHash: string;
    sessionFamilyId: string;
    refreshTokenHash: string;
    expiresAt: Date;
  }): Promise<User> {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: params.name,
          email: params.email,
          passwordHash: params.passwordHash,
        },
      });

      await tx.userSession.create({
        data: {
          userId: user.id,
          sessionFamilyId: params.sessionFamilyId,
          refreshTokenHash: params.refreshTokenHash,
          expiresAt: params.expiresAt,
        },
      });

      if (available())
        await tx.mailDelivery.create({ data: { purpose: 'VERIFY', userId: user.id } });
      return user;
    });
  },

  async createSession(params: {
    expectedHash: string | null;
    userId: string;
    sessionFamilyId: string;
    refreshTokenHash: string;
    expiresAt: Date;
  }): Promise<UserSession> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${params.userId}::uuid FOR UPDATE`;
      if (
        !(await tx.user.findFirst({
          where: { id: params.userId, passwordHash: params.expectedHash },
        }))
      )
        throw new AppError('Sign in again', 401, 'SESSION_EXPIRED');
      return tx.userSession.create({
        data: {
          userId: params.userId,
          sessionFamilyId: params.sessionFamilyId,
          refreshTokenHash: params.refreshTokenHash,
          expiresAt: params.expiresAt,
        },
      });
    });
  },

  async findSessionByTokenHash(refreshTokenHash: string): Promise<SessionWithUser | null> {
    return prisma.userSession.findUnique({
      where: { refreshTokenHash },
      include: { user: true },
    });
  },

  async rotateSessionAtomically(params: {
    sessionId: string;
    userId: string;
    sessionFamilyId: string;
    newRefreshTokenHash: string;
    newExpiresAt: Date;
    now: Date;
  }): Promise<UserSession | null> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${params.userId}::uuid FOR UPDATE`;
      const updated = await tx.userSession.updateMany({
        where: {
          id: params.sessionId,
          revokedAt: null,
          expiresAt: { gt: params.now },
        },
        data: {
          revokedAt: params.now,
          rotatedAt: params.now,
          lastUsedAt: params.now,
        },
      });

      if (updated.count !== 1) {
        return null;
      }

      return tx.userSession.create({
        data: {
          userId: params.userId,
          sessionFamilyId: params.sessionFamilyId,
          refreshTokenHash: params.newRefreshTokenHash,
          expiresAt: params.newExpiresAt,
        },
      });
    });
  },

  async revokeSessionFamily(sessionFamilyId: string, now: Date): Promise<void> {
    await prisma.userSession.updateMany({
      where: {
        sessionFamilyId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });
  },

  async revokeSessionByTokenHash(refreshTokenHash: string, now: Date): Promise<string | null> {
    const session = await prisma.userSession.findUnique({
      where: { refreshTokenHash },
      select: { id: true, sessionFamilyId: true, revokedAt: true },
    });

    if (!session || session.revokedAt !== null) {
      return null;
    }

    const result = await prisma.userSession.updateMany({
      where: {
        id: session.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    return result.count === 1 ? session.sessionFamilyId : null;
  },

  async revokeAllUserSessions(userId: string, now: Date): Promise<void> {
    await prisma.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });
  },
};
