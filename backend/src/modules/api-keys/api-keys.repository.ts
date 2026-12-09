import { prisma } from '../../infrastructure/database/prisma';

const safeApiKeySelect = {
  id: true,
  environmentId: true,
  name: true,
  keyPrefix: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

export const apiKeysRepository = {
  async findEnvironmentInProjectWorkspace(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
  }) {
    return prisma.projectEnvironment.findFirst({
      where: {
        id: params.environmentId,
        projectId: params.projectId,
        project: {
          workspaceId: params.workspaceId,
        },
      },
      include: {
        project: {
          include: {
            workspace: true,
          },
        },
      },
    });
  },

  async listKeysForEnvironment(environmentId: string) {
    return prisma.projectApiKey.findMany({
      where: { environmentId },
      select: safeApiKeySelect,
      orderBy: { createdAt: 'desc' },
    });
  },

  async createKey(params: {
    environmentId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    expiresAt: Date | null;
  }) {
    return prisma.projectApiKey.create({
      data: params,
      select: safeApiKeySelect,
    });
  },

  async findKeyInEnvironment(environmentId: string, keyId: string) {
    return prisma.projectApiKey.findFirst({
      where: {
        id: keyId,
        environmentId,
      },
      select: safeApiKeySelect,
    });
  },

  async revokeKey(keyId: string, revokedAt: Date) {
    return prisma.projectApiKey.update({
      where: { id: keyId },
      data: { revokedAt },
      select: safeApiKeySelect,
    });
  },

  async rotateKeyTransactional(params: {
    oldKeyId: string;
    environmentId: string;
    newName: string;
    newKeyPrefix: string;
    newKeyHash: string;
    newExpiresAt: Date | null;
    now: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      await tx.projectApiKey.updateMany({
        where: {
          id: params.oldKeyId,
          environmentId: params.environmentId,
          revokedAt: null,
        },
        data: { revokedAt: params.now },
      });

      return tx.projectApiKey.create({
        data: {
          environmentId: params.environmentId,
          name: params.newName,
          keyPrefix: params.newKeyPrefix,
          keyHash: params.newKeyHash,
          expiresAt: params.newExpiresAt,
        },
        select: safeApiKeySelect,
      });
    });
  },

  async findByKeyHashWithContext(keyHash: string) {
    return prisma.projectApiKey.findUnique({
      where: { keyHash },
      include: {
        environment: {
          include: {
            project: {
              include: {
                workspace: true,
              },
            },
          },
        },
      },
    });
  },

  async touchLastUsedAt(keyId: string, now: Date): Promise<void> {
    await prisma.projectApiKey.updateMany({
      where: { id: keyId },
      data: { lastUsedAt: now },
    });
  },
};
