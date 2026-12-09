import express, { Router } from 'express';
import { authenticateApiKey } from '../../middleware/authenticateApiKey';
import { telemetryIngestRateLimiter } from '../../middleware/rateLimiters';
import { asyncHandler } from '../../utils/asyncHandler';
import { telemetryController } from './telemetry.controller';

const router = Router();

router.post(
  '/ingest',
  express.json({ limit: '256kb' }),
  telemetryIngestRateLimiter,
  authenticateApiKey,
  asyncHandler(telemetryController.ingest),
);

export const telemetryRouter = router;
