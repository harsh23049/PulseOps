import type { RequestHandler } from 'express';
import { PulseOps } from './client';
import type { PulseOpsConfig } from './types';

export { PulseOps } from './client';
export type {
  PulseOpsConfig,
  PulseOpsEnvironment,
  PulseOpsStats,
  TelemetryErrorMetadata,
  TelemetryEvent,
} from './types';

let defaultClient: PulseOps | null = null;

export function init(config: PulseOpsConfig): PulseOps {
  defaultClient = new PulseOps(config);
  return defaultClient;
}

export function requestMiddleware(): RequestHandler {
  if (!defaultClient) {
    return (_req, _res, next) => next();
  }
  return defaultClient.middleware();
}
