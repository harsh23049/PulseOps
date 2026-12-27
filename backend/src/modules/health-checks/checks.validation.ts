import { z } from 'zod';
import { CheckMethod, CheckState, IncidentSeverity, CheckFailure } from '@prisma/client';
import { env } from '../../config/env';
import { page } from '../incidents/incidents.validation';
const integer = (min: number, max: number) => z.number().int().min(min).max(max);
export const fields = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullable().default(null),
  url: z.string().max(2048),
  method: z.nativeEnum(CheckMethod).default('GET'),
  expectedStatus: integer(200, 599).default(200),
  timeoutMs: integer(250, env.CHECK_MAX_TIMEOUT_MS).default(
    Math.min(env.CHECK_MAX_TIMEOUT_MS, 3000),
  ),
  intervalSeconds: integer(env.CHECK_MIN_INTERVAL_SECONDS, 86400).default(
    Math.max(60, env.CHECK_MIN_INTERVAL_SECONDS),
  ),
  failureCount: integer(1, 100).default(3),
  recoveryCount: integer(1, 100).default(2),
  severity: z.nativeEnum(IncidentSeverity).default('WARNING'),
  cooldownSeconds: integer(0, 86400).default(300),
  enabled: z.boolean().default(true),
});
export const config = fields.strict().refine((c) => c.timeoutMs <= c.intervalSeconds * 1000, {
  path: ['timeoutMs'],
  message: 'Timeout cannot exceed the interval',
});
export const patch = fields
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
