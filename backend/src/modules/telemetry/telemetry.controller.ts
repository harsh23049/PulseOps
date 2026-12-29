import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/AppError';
import { telemetryService } from './telemetry.service';
import { ingestTelemetrySchema } from './telemetry.validation';

export const telemetryController = {
  async ingest(req: Request, res: Response) {
    if (!req.apiKeyContext) {
      throw new AppError('Project API key authentication required', 401, 'MISSING_API_KEY');
    }

    // Bound collection length before Zod allocates per-item validation errors.
    if (Array.isArray(req.body?.events) && req.body.events.length > 100)
      throw new AppError('Batch size cannot exceed 100 events', 400, 'VALIDATION_ERROR');
    const parsed = ingestTelemetrySchema.parse(req.body);
    const result = await telemetryService.ingestBatch(req.apiKeyContext, parsed.events);

    return sendSuccess(res, result, 202);
  },
};
