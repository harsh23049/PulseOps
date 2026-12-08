import type { EnvironmentType } from '@prisma/client';

export interface ProjectEnvironmentDto {
  id: string;
  projectId: string;
  type: EnvironmentType;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectDto {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
  environments: ProjectEnvironmentDto[];
}
