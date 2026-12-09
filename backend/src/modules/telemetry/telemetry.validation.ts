import { z } from 'zod';

const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const MAX_PAST_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const telemetryErrorSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  code: z.string().trim().min(1).max(64).optional(),
  message: z.string().trim().min(1).max(300).optional(),
});

export const telemetryEventSchema = z.object({
  eventId: z
    .string()
    .trim()
    .min(1, 'eventId is required')
    .max(64, 'eventId must be at most 64 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'eventId contains invalid characters'),
  schemaVersion: z.literal(1),
  timestamp: z
    .string()
    .datetime({ offset: true, message: 'timestamp must be a valid ISO-8601 datetime' })
    .refine((value) => {
      const parsedMs = Date.parse(value);
      const now = Date.now();
      return parsedMs <= now + MAX_FUTURE_SKEW_MS && parsedMs >= now - MAX_PAST_AGE_MS;
    }, 'timestamp is outside allowed clock-skew window'),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
  route: z
    .string()
    .trim()
    .min(1, 'route is required')
    .max(256, 'route must be at most 256 characters')
    .refine(
      (value) => value.startsWith('/') && !value.includes('?') && !value.includes('#'),
      'route must start with / and must not contain query strings or fragments',
    ),
  statusCode: z.number().int().min(100).max(599),
  durationMs: z.number().finite().min(0).max(86_400_000),
  service: z.string().trim().min(1).max(100).optional(),
  environment: z.enum(['DEVELOPMENT', 'STAGING', 'PRODUCTION']).optional(),
  error: telemetryErrorSchema.optional(),
});

export const ingestTelemetrySchema = z.object({
  events: z
    .array(telemetryEventSchema)
    .min(1, 'At least one telemetry event is required')
    .max(100, 'Batch size cannot exceed 100 events'),
});

export type IngestTelemetryInput = z.infer<typeof ingestTelemetrySchema>;
