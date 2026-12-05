import type { NextFunction, Request, Response } from 'express';

export interface PulseOpsConfig {
  apiKey: string;
  serviceName: string;
  endpoint: string;
  environment?: string;
}

export function init(_config: PulseOpsConfig): void {
  // SDK initialization will be implemented in the telemetry milestone.
}

export function requestMiddleware() {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    // Telemetry capture will be implemented in the telemetry milestone.
    next();
  };
}
