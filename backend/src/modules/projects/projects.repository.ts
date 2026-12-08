import { EnvironmentType } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';

const DEFAULT_ENVIRONMENTS: EnvironmentType[] = [
  EnvironmentType.DEVELOPMENT,
  EnvironmentType.STAGING,
  EnvironmentType.PRODUCTION,
];

export const projectsRepository = {
  async createProjectWithEnvironments(params: {
    workspaceId: string;
    name: string;
    slug: string;
    description?: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          workspaceId: params.workspaceId,
          name: params.name,
          slug: params.slug,
          description: params.description ?? null,
        },
      });

      await tx.projectEnvironment.createMany({
        data: DEFAULT_ENVIRONMENTS.map((type) => ({
          projectId: project.id,
          type,
        })),
      });

      return tx.project.findUniqueOrThrow({
        where: { id: project.id },
        include: {
          environments: { orderBy: { type: 'asc' } },
        },
      });
    });
  },

  async listActiveProjects(workspaceId: string) {
    return prisma.project.findMany({
      where: {
        workspaceId,
        archivedAt: null,
      },
      include: {
        environments: { orderBy: { type: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });
  },

  async findProjectInWorkspace(workspaceId: string, projectId: string) {
    return prisma.project.findFirst({
      where: {
        id: projectId,
        workspaceId,
      },
      include: {
        environments: { orderBy: { type: 'asc' } },
      },
    });
  },

  async updateProject(
    projectId: string,
    data: { name?: string; slug?: string; description?: string | null },
  ) {
    return prisma.project.update({
      where: { id: projectId },
      data,
      include: {
        environments: { orderBy: { type: 'asc' } },
      },
    });
  },

  async archiveProject(projectId: string, archivedAt: Date) {
    return prisma.project.update({
      where: { id: projectId },
      data: { archivedAt },
    });
  },

  async listEnvironments(projectId: string) {
    return prisma.projectEnvironment.findMany({
      where: { projectId },
      orderBy: { type: 'asc' },
    });
  },

  async createEnvironment(projectId: string, type: EnvironmentType) {
    return prisma.projectEnvironment.create({
      data: { projectId, type },
    });
  },
};
