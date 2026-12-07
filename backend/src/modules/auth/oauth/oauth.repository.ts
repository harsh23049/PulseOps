import type { OAuthAccount, User } from '@prisma/client';
import { prisma } from '../../../infrastructure/database/prisma';

export type OAuthAccountWithUser = OAuthAccount & { user: User };

export const oauthRepository = {
  async findOAuthAccount(
    provider: string,
    providerAccountId: string,
  ): Promise<OAuthAccountWithUser | null> {
    return prisma.oAuthAccount.findUnique({
      where: {
        provider_providerAccountId: {
          provider,
          providerAccountId,
        },
      },
      include: { user: true },
    });
  },

  async findUserByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { email } });
  },

  async findUserById(id: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { id } });
  },

  async createUserWithOAuthAccount(params: {
    name: string;
    email: string;
    emailVerified: boolean;
    provider: string;
    providerAccountId: string;
  }): Promise<User> {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: params.name,
          email: params.email,
          passwordHash: null,
          emailVerified: params.emailVerified,
        },
      });

      await tx.oAuthAccount.create({
        data: {
          userId: user.id,
          provider: params.provider,
          providerAccountId: params.providerAccountId,
        },
      });

      return user;
    });
  },

  async createOAuthAccount(params: {
    userId: string;
    provider: string;
    providerAccountId: string;
  }): Promise<OAuthAccount> {
    return prisma.oAuthAccount.create({
      data: {
        userId: params.userId,
        provider: params.provider,
        providerAccountId: params.providerAccountId,
      },
    });
  },
};
