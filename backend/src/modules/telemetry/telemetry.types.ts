export interface TelemetryErrorInput {
  name?: string;
  code?: string;
  message?: string;
}

export interface TelemetryEventInput {
  eventId: string;
  schemaVersion: 1;
  timestamp: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
  route: string;
  statusCode: number;
  durationMs: number;
  service?: string;
  environment?: 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
  error?: TelemetryErrorInput;
}

export interface IngestTelemetryResult {
  accepted: number;
  inserted: number;
  deduplicated: number;
}
