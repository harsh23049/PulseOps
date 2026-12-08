import crypto from 'node:crypto';
import { EnvironmentType, Prisma } from '@prisma/client';
import { AppError } from '../../utils/AppError';
import { slugSchema } from '../workspaces/workspaces.validation';
import { projectsRepository } from './projects.repository';
import type { ProjectDto, ProjectEnvironmentDto } from './projects.types';

function generateProjectSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 88);

  const suffix = crypto.randomBytes(3).toString('hex');
  const candidate = base.length >= 2 ? `${base}-${suffix}` : `proj-${suffix}`;
  return slugSchema.parse(candidate);
}

async function requireActiveProject(workspaceId: string, projectId: string) {
  const project = await projectsRepository.findProjectInWorkspace(workspaceId, projectId);
  if (!project) {
    throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
  }
  if (project.archivedAt !== null) {
    throw new AppError('Project has been archived', 403, 'PROJECT_ARCHIVED');
  }
  return project;
}

export const projectsService = {
  async createProject(
    workspaceId: string,
    input: { name: string; slug?: string; description?: string },
  ): Promise<ProjectDto> {
    const slug = input.slug ? slugSchema.parse(input.slug) : generateProjectSlug(input.name);

    try {
      return await projectsRepository.createProjectWithEnvironments({
        workspaceId,
        name: input.name.trim(),
        slug,
        description: input.description?.trim(),
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(
          'A project with this slug already exists in this workspace',
          409,
          'PROJECT_SLUG_EXISTS',
        );
      }
      throw err;
    }
  },

  async listProjects(workspaceId: string): Promise<ProjectDto[]> {
    return projectsRepository.listActiveProjects(workspaceId);
  },

  async getProject(workspaceId: string, projectId: string): Promise<ProjectDto> {
    return requireActiveProject(workspaceId, projectId);
  },

  async updateProject(
    workspaceId: string,
    projectId: string,
    input: { name?: string; slug?: string; description?: string | null },
  ): Promise<ProjectDto> {
    await requireActiveProject(workspaceId, projectId);

    const updateData: { name?: string; slug?: string; description?: string | null } = {};
    if (input.name !== undefined) updateData.name = input.name.trim();
    if (input.slug !== undefined) updateData.slug = slugSchema.parse(input.slug);
    if (input.description !== undefined) {
      updateData.description = input.description === null ? null : input.description.trim();
    }

    try {
      return await projectsRepository.updateProject(projectId, updateData);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(
          'A project with this slug already exists in this workspace',
          409,
          'PROJECT_SLUG_EXISTS',
        );
      }
      throw err;
    }
  },

  async archiveProject(
    workspaceId: string,
    projectId: string,
  ): Promise<{ archived: true; projectId: string }> {
    await requireActiveProject(workspaceId, projectId);
    await projectsRepository.archiveProject(projectId, new Date());
    return { archived: true, projectId };
  },

  async listEnvironments(workspaceId: string, projectId: string): Promise<ProjectEnvironmentDto[]> {
    await requireActiveProject(workspaceId, projectId);
    return projectsRepository.listEnvironments(projectId);
  },

  async createEnvironment(
    workspaceId: string,
    projectId: string,
    type: EnvironmentType,
  ): Promise<ProjectEnvironmentDto> {
    await requireActiveProject(workspaceId, projectId);

    try {
      return await projectsRepository.createEnvironment(projectId, type);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(
          `Environment ${type} already exists for this project`,
          409,
          'ENVIRONMENT_ALREADY_EXISTS',
        );
      }
      throw err;
    }
  },
};
