import { z } from 'zod';
import { CheckMethod, CheckState, IncidentSeverity, CheckFailure } from '@prisma/client';
import { env } from '../../config/env';
import { page } from '../incidents/incidents.validation';
const integer = (min: number, max: number) => z.number().int().min(min).max(max);
const editable = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullable(),
  url: z.string().max(2048),
  method: z.nativeEnum(CheckMethod),
  expectedStatus: integer(200, 599),
  timeoutMs: integer(250, env.CHECK_MAX_TIMEOUT_MS),
  intervalSeconds: integer(env.CHECK_MIN_INTERVAL_SECONDS, 86400),
  failureCount: integer(1, 100),
  recoveryCount: integer(1, 100),
  severity: z.nativeEnum(IncidentSeverity),
  cooldownSeconds: integer(0, 86400),
  enabled: z.boolean(),
});
// Zod 4 applies defaults even to omitted optional fields. Keep them out of PATCH.
export const fields = editable.extend({
  description: editable.shape.description.default(null),
  method: editable.shape.method.default('GET'),
  expectedStatus: editable.shape.expectedStatus.default(200),
  timeoutMs: editable.shape.timeoutMs.default(Math.min(env.CHECK_MAX_TIMEOUT_MS, 3000)),
  intervalSeconds: editable.shape.intervalSeconds.default(
    Math.max(60, env.CHECK_MIN_INTERVAL_SECONDS),
  ),
  failureCount: editable.shape.failureCount.default(3),
  recoveryCount: editable.shape.recoveryCount.default(2),
  severity: editable.shape.severity.default('WARNING'),
  cooldownSeconds: editable.shape.cooldownSeconds.default(300),
  enabled: editable.shape.enabled.default(true),
});
export const config = fields.strict().refine((c) => c.timeoutMs <= c.intervalSeconds * 1000, {
  path: ['timeoutMs'],
  message: 'Timeout cannot exceed the interval',
});
export const patch = editable
  .partial()
  .extend({ version: integer(1, 2147483647) })
  .strict()
  .refine((c) => Object.keys(c).length > 1);
export const range = z.enum(['1h', '24h', '7d', '30d']).default('24h');
export const filters = page.extend({
  state: z.nativeEnum(CheckState).optional(),
  severity: z.nativeEnum(IncidentSeverity).optional(),
  range,
});
export const history = page.extend({ failure: z.nativeEnum(CheckFailure).optional(), range });
export type Range = z.infer<typeof range>;
