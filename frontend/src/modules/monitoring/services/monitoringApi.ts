import { apiClient } from '../../../lib/axios';
import type {
  MonitoringOverview,
  MonitoringRange,
  PaginatedEndpoints,
  PaginatedRecentErrors,
} from '../types/monitoring.types';

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
}

export const monitoringApi = {
  async getOverview(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    range: MonitoringRange;
  }): Promise<MonitoringOverview> {
    const res = await apiClient.get<ApiEnvelope<MonitoringOverview>>(
      `/workspaces/${params.workspaceId}/projects/${params.projectId}/monitoring/overview`,
      {
        params: {
          environmentId: params.environmentId,
          range: params.range,
        },
      },
    );
    return res.data.data;
  },

  async getEndpoints(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    range: MonitoringRange;
    page?: number;
    limit?: number;
  }): Promise<PaginatedEndpoints> {
    const res = await apiClient.get<ApiEnvelope<PaginatedEndpoints>>(
      `/workspaces/${params.workspaceId}/projects/${params.projectId}/monitoring/endpoints`,
      {
        params: {
          environmentId: params.environmentId,
          range: params.range,
          page: params.page ?? 1,
          limit: params.limit ?? 10,
        },
      },
    );
    return res.data.data;
  },

  async getRecentErrors(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    range: MonitoringRange;
    page?: number;
    limit?: number;
  }): Promise<PaginatedRecentErrors> {
    const res = await apiClient.get<ApiEnvelope<PaginatedRecentErrors>>(
      `/workspaces/${params.workspaceId}/projects/${params.projectId}/monitoring/errors`,
      {
        params: {
          environmentId: params.environmentId,
          range: params.range,
          page: params.page ?? 1,
          limit: params.limit ?? 10,
        },
      },
    );
    return res.data.data;
  },
};
