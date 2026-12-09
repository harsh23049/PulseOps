export type MonitoringRange = '1h' | '24h' | '7d' | '30d';

export interface MonitoringTimeBucket {
  timestamp: string;
  totalRequests: number;
  failedRequests: number;
  avgLatencyMs: number;
}

export interface MonitoringOverview {
  environmentId: string;
  range: MonitoringRange;
  errorPolicy: string;
  summary: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    errorRate: number;
    avgLatencyMs: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    p99LatencyMs: number | null;
  };
  timeSeries: MonitoringTimeBucket[];
}

export interface EndpointMetric {
  method: string;
  route: string;
  totalRequests: number;
  failedRequests: number;
  errorRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
}

export interface PaginatedEndpoints {
  items: EndpointMetric[];
  page: number;
  limit: number;
  total: number;
}

export interface RecentErrorItem {
  id: string;
  eventId: string;
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  timestamp: string;
  service: string | null;
  errorName: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface PaginatedRecentErrors {
  items: RecentErrorItem[];
  page: number;
  limit: number;
  total: number;
}
