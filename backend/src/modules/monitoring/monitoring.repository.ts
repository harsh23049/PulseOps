import { Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
import type {
  EndpointMetricDto,
  MonitoringRange,
  MonitoringTimeBucketDto,
  RecentErrorDto,
} from './monitoring.types';

interface OverviewSummaryRow {
  total_requests: number;
  failed_requests: number;
  avg_latency_ms: number | null;
  p50_latency_ms: number | null;
  p95_latency_ms: number | null;
  p99_latency_ms: number | null;
}

interface TimeBucketRow {
  bucket: Date;
  total_requests: number;
  failed_requests: number;
  avg_latency_ms: number;
}

interface EndpointMetricRow {
  method: string;
  route: string;
  total_requests: number;
  failed_requests: number;
  avg_latency_ms: number;
  p95_latency_ms: number;
}

function getBucketGranularity(range: MonitoringRange): 'minute' | 'hour' | 'day' {
  switch (range) {
    case '1h':
      return 'minute';
    case '24h':
    case '7d':
      return 'hour';
    case '30d':
      return 'day';
  }
}

export const monitoringRepository = {
  async findAuthorizedEnvironment(params: {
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
          archivedAt: null,
        },
      },
      select: {
        id: true,
        type: true,
        projectId: true,
      },
    });
  },

  async getOverviewSummary(
    environmentId: string,
    since: Date,
    until: Date,
    db: Prisma.TransactionClient = prisma,
  ) {
    const rows = await db.$queryRaw<OverviewSummaryRow[]>`
      SELECT
        COUNT(*)::int AS total_requests,
        COUNT(*) FILTER (WHERE status_code >= 500)::int AS failed_requests,
        AVG(duration_ms)::float AS avg_latency_ms,
        PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY duration_ms)::float AS p50_latency_ms,
        PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_ms)::float AS p95_latency_ms,
        PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY duration_ms)::float AS p99_latency_ms
      FROM telemetry_events
      WHERE environment_id = ${environmentId}::uuid
        AND timestamp BETWEEN ${since} AND ${until}
    `;

    const row = rows[0];
    const totalRequests = row?.total_requests ?? 0;
    const failedRequests = row?.failed_requests ?? 0;
    const successfulRequests = Math.max(0, totalRequests - failedRequests);
    const errorRate =
      totalRequests > 0 ? Number(((failedRequests / totalRequests) * 100).toFixed(2)) : 0;

    return {
      totalRequests,
      successfulRequests,
      failedRequests,
      errorRate,
      avgLatencyMs:
        row?.avg_latency_ms !== null && row?.avg_latency_ms !== undefined
          ? Number(row.avg_latency_ms.toFixed(2))
          : null,
      p50LatencyMs:
        row?.p50_latency_ms !== null && row?.p50_latency_ms !== undefined
          ? Number(row.p50_latency_ms.toFixed(2))
          : null,
      p95LatencyMs:
        row?.p95_latency_ms !== null && row?.p95_latency_ms !== undefined
          ? Number(row.p95_latency_ms.toFixed(2))
          : null,
      p99LatencyMs:
        row?.p99_latency_ms !== null && row?.p99_latency_ms !== undefined
          ? Number(row.p99_latency_ms.toFixed(2))
          : null,
    };
  },

  async getTimeSeries(
    environmentId: string,
    since: Date,
    until: Date,
    range: MonitoringRange,
  ): Promise<MonitoringTimeBucketDto[]> {
    const granularity = getBucketGranularity(range);
    const truncExpr = Prisma.raw(`'${granularity}'`);

    const rows = await prisma.$queryRaw<TimeBucketRow[]>`
      SELECT
        date_trunc(${truncExpr}, timestamp) AS bucket,
        COUNT(*)::int AS total_requests,
        COUNT(*) FILTER (WHERE status_code >= 500)::int AS failed_requests,
        AVG(duration_ms)::float AS avg_latency_ms
      FROM telemetry_events
      WHERE environment_id = ${environmentId}::uuid
        AND timestamp BETWEEN ${since} AND ${until}
      GROUP BY bucket
      ORDER BY bucket ASC
    `;

    return rows.map((row) => ({
      timestamp: row.bucket.toISOString(),
      totalRequests: row.total_requests,
      failedRequests: row.failed_requests,
      avgLatencyMs: Number((row.avg_latency_ms ?? 0).toFixed(2)),
    }));
  },

  async getEndpointMetrics(params: {
    environmentId: string;
    since: Date;
    until: Date;
    page: number;
    limit: number;
  }): Promise<{ items: EndpointMetricDto[]; total: number }> {
    const offset = (params.page - 1) * params.limit;

    const [rows, countRows] = await Promise.all([
      prisma.$queryRaw<EndpointMetricRow[]>`
        SELECT
          method,
          route,
          COUNT(*)::int AS total_requests,
          COUNT(*) FILTER (WHERE status_code >= 500)::int AS failed_requests,
          AVG(duration_ms)::float AS avg_latency_ms,
          PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_ms)::float AS p95_latency_ms
        FROM telemetry_events
        WHERE environment_id = ${params.environmentId}::uuid
          AND timestamp BETWEEN ${params.since} AND ${params.until}
        GROUP BY method, route
        ORDER BY total_requests DESC, route ASC
        LIMIT ${params.limit}
        OFFSET ${offset}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(*)::int AS total
        FROM (
          SELECT 1
          FROM telemetry_events
          WHERE environment_id = ${params.environmentId}::uuid
            AND timestamp BETWEEN ${params.since} AND ${params.until}
          GROUP BY method, route
        ) grouped
      `,
    ]);

    return {
      total: countRows[0]?.total ?? 0,
      items: rows.map((row) => ({
        method: row.method,
        route: row.route,
        totalRequests: row.total_requests,
        failedRequests: row.failed_requests,
        errorRate:
          row.total_requests > 0
            ? Number(((row.failed_requests / row.total_requests) * 100).toFixed(2))
            : 0,
        avgLatencyMs: Number((row.avg_latency_ms ?? 0).toFixed(2)),
        p95LatencyMs: Number((row.p95_latency_ms ?? 0).toFixed(2)),
      })),
    };
  },

  async getRecentErrors(params: {
    environmentId: string;
    since: Date;
    until: Date;
    page: number;
    limit: number;
  }): Promise<{ items: RecentErrorDto[]; total: number }> {
    const where = {
      environmentId: params.environmentId,
      timestamp: { gte: params.since, lte: params.until },
      statusCode: { gte: 500 },
    };

    const [rows, total] = await Promise.all([
      prisma.telemetryEvent.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        select: {
          id: true,
          eventId: true,
          method: true,
          route: true,
          statusCode: true,
          durationMs: true,
          timestamp: true,
          service: true,
          errorName: true,
          errorCode: true,
          errorMessage: true,
        },
      }),
      prisma.telemetryEvent.count({ where }),
    ]);

    return {
      total,
      items: rows.map((row) => ({
        id: row.id,
        eventId: row.eventId,
        method: row.method,
        route: row.route,
        statusCode: row.statusCode,
        durationMs: row.durationMs,
        timestamp: row.timestamp.toISOString(),
        service: row.service,
        errorName: row.errorName,
        errorCode: row.errorCode,
        errorMessage: row.errorMessage,
      })),
    };
  },
};
