export type PulseOpsEnvironment = 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';

export interface TelemetryErrorMetadata {
  name?: string;
  code?: string;
  message?: string;
}

export interface TelemetryEvent {
  eventId: string;
  schemaVersion: 1;
  timestamp: string;
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  service?: string;
  environment?: PulseOpsEnvironment;
  error?: TelemetryErrorMetadata;
}

export interface PulseOpsConfig {
  apiKey: string;
  endpoint?: string;
  serviceName?: string;
  environment?: PulseOpsEnvironment | string;
  batchSize?: number;
  flushIntervalMs?: number;
  maxBufferSize?: number;
  requestTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  maxRetryDelayMs?: number;
  maxRetries?: number;
  requestLifecycleTimeoutMs?: number;
  excludeRoutes?: Array<string | RegExp>;
  enabled?: boolean;
  onError?: (err: unknown) => void;
  fetchImpl?: typeof fetch;
}

export interface PulseOpsStats {
  aborted: number;
  timedOut: number;
  retried: number;
  buffered: number;
  dropped: number;
  sent: number;
  failed: number;
}
