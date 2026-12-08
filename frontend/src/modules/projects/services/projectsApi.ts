import { apiClient } from '../../../lib/axios';
import type { ApiSuccessEnvelope } from '../../auth/types/auth.types';
import type {
  ApiKeyMetadata,
  CreateApiKeyResult,
  EnvironmentType,
  Project,
  ProjectEnvironment,
} from '../types/project.types';

export const projectsApi = {
  async list(workspaceId: string): Promise<Project[]> {
    const res = await apiClient.get<ApiSuccessEnvelope<{ projects: Project[] }>>(
      `/workspaces/${workspaceId}/projects`,
    );
    return res.data.data.projects;
  },

  async getOne(workspaceId: string, projectId: string): Promise<Project> {
    const res = await apiClient.get<ApiSuccessEnvelope<{ project: Project }>>(
      `/workspaces/${workspaceId}/projects/${projectId}`,
    );
    return res.data.data.project;
  },

  async create(
    workspaceId: string,
    payload: { name: string; slug?: string; description?: string },
  ): Promise<Project> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ project: Project }>>(
      `/workspaces/${workspaceId}/projects`,
      payload,
    );
    return res.data.data.project;
  },

  async update(
    workspaceId: string,
    projectId: string,
    payload: { name?: string; slug?: string; description?: string | null },
  ): Promise<Project> {
    const res = await apiClient.patch<ApiSuccessEnvelope<{ project: Project }>>(
      `/workspaces/${workspaceId}/projects/${projectId}`,
      payload,
    );
    return res.data.data.project;
  },

  async archive(workspaceId: string, projectId: string): Promise<void> {
    await apiClient.post(`/workspaces/${workspaceId}/projects/${projectId}/archive`);
  },

  async createEnvironment(
    workspaceId: string,
    projectId: string,
    type: EnvironmentType,
  ): Promise<ProjectEnvironment> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ environment: ProjectEnvironment }>>(
      `/workspaces/${workspaceId}/projects/${projectId}/environments`,
      { type },
    );
    return res.data.data.environment;
  },

  async listApiKeys(
    workspaceId: string,
    projectId: string,
    environmentId: string,
  ): Promise<ApiKeyMetadata[]> {
    const res = await apiClient.get<ApiSuccessEnvelope<{ apiKeys: ApiKeyMetadata[] }>>(
      `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/api-keys`,
    );
    return res.data.data.apiKeys;
  },

  async createApiKey(
    workspaceId: string,
    projectId: string,
    environmentId: string,
    payload: { name: string; expiresInDays?: number },
  ): Promise<CreateApiKeyResult> {
    const res = await apiClient.post<ApiSuccessEnvelope<CreateApiKeyResult>>(
      `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/api-keys`,
      payload,
    );
    return res.data.data;
  },

  async revokeApiKey(
    workspaceId: string,
    projectId: string,
    environmentId: string,
    keyId: string,
  ): Promise<ApiKeyMetadata> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ apiKey: ApiKeyMetadata }>>(
      `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/api-keys/${keyId}/revoke`,
    );
    return res.data.data.apiKey;
  },

  async rotateApiKey(
    workspaceId: string,
    projectId: string,
    environmentId: string,
    keyId: string,
    payload?: { name?: string; expiresInDays?: number },
  ): Promise<CreateApiKeyResult> {
    const res = await apiClient.post<ApiSuccessEnvelope<CreateApiKeyResult>>(
      `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/api-keys/${keyId}/rotate`,
      payload ?? {},
    );
    return res.data.data;
  },
};
