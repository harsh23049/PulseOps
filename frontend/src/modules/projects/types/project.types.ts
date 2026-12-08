export type EnvironmentType = 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';

export interface ProjectEnvironment {
  id: string;
  projectId: string;
  type: EnvironmentType;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  environments: ProjectEnvironment[];
}

export interface ApiKeyMetadata {
  id: string;
  environmentId: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreateApiKeyResult {
  apiKey: ApiKeyMetadata;
  rawKey: string;
}
