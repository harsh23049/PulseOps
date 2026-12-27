import { AppError } from '../../utils/AppError';
import { monitoringRepository } from './monitoring.repository';
import type {
  MonitoringOverviewDto,
  MonitoringRange,
  PaginatedEndpointsDto,
  PaginatedRecentErrorsDto,
} from './monitoring.types';

const ERROR_POLICY = 'HTTP 5xx responses are classified as server errors';

function getRangeStartDate(range: MonitoringRange, now: number): Date {
  switch (range) {
    case '1h':
      return new Date(now - 60 * 60 * 1000);
    case '24h':
      return new Date(now - 24 * 60 * 60 * 1000);
    case '7d':
      return new Date(now - 7 * 24 * 60 * 60 * 1000);
    case '30d':
      return new Date(now - 30 * 24 * 60 * 60 * 1000);
  }
}

async function ensureAuthorizedEnvironment(params: {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}) {
  const env = await monitoringRepository.findAuthorizedEnvironment(params);
  if (!env) {
    throw new AppError('Environment not found', 404, 'ENVIRONMENT_NOT_FOUND');
  }
  return env;
}

export const monitoringService = {
  async getOverview(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    range: MonitoringRange;
  }): Promise<MonitoringOverviewDto> {
    await ensureAuthorizedEnvironment(params);
    const until = new Date();
    const since = getRangeStartDate(params.range, until.getTime());

    const [summary, timeSeries] = await Promise.all([
      monitoringRepository.getOverviewSummary(params.environmentId, since, until),
      monitoringRepository.getTimeSeries(params.environmentId, since, until, params.range),
    ]);

    return {
      environmentId: params.environmentId,
      range: params.range,
      errorPolicy: ERROR_POLICY,
      summary,
      timeSeries,
    };
  },

  async getEndpoints(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    range: MonitoringRange;
    page: number;
    limit: number;
  }): Promise<PaginatedEndpointsDto> {
    await ensureAuthorizedEnvironment(params);
    const until = new Date();
    const since = getRangeStartDate(params.range, until.getTime());

    const result = await monitoringRepository.getEndpointMetrics({
      environmentId: params.environmentId,
      since,
      until,
      page: params.page,
      limit: params.limit,
    });

    return {
      items: result.items,
      page: params.page,
      limit: params.limit,
      total: result.total,
    };
  },

  async getRecentErrors(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    range: MonitoringRange;
    page: number;
    limit: number;
  }): Promise<PaginatedRecentErrorsDto> {
    await ensureAuthorizedEnvironment(params);
    const until = new Date();
    const since = getRangeStartDate(params.range, until.getTime());

    const result = await monitoringRepository.getRecentErrors({
      environmentId: params.environmentId,
      since,
      until,
      page: params.page,
      limit: params.limit,
    });

    return {
      items: result.items,
      page: params.page,
      limit: params.limit,
      total: result.total,
    };
  },
};
