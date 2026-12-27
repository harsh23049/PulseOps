import {
  AlertMetric,
  AlertOperator,
  AlertSeverity,
  AlertState,
  AlertOutcome,
  AlertEventType,
} from '@prisma/client';
import { z } from 'zod';

const integer = (min: number, max: number) => z.number().int().min(min).max(max);
const fields = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullable().default(null),
  metric: z.nativeEnum(AlertMetric),
  operator: z.nativeEnum(AlertOperator),
  threshold: z.number().finite().nonnegative().max(1_000_000_000),
  windowSeconds: integer(5, 86400).default(300),
  frequencySeconds: integer(5, 3600).default(60),
  minSamples: integer(1, 1_000_000).default(1),
  breachCount: integer(1, 100).default(1),
  recoveryCount: integer(1, 100).default(1),
  cooldownSeconds: integer(0, 86400).default(300),
  severity: z.nativeEnum(AlertSeverity).default('WARNING'),
  enabled: z.boolean().default(true),
});
export const ruleConfig = fields.strict().superRefine((r, ctx) => {
  function invalid(path: string, message: string) {
    ctx.addIssue({ code: 'custom', path: [path], message });
  }
  if (r.frequencySeconds > r.windowSeconds) invalid('frequencySeconds', 'Frequency exceeds window');
  if (r.metric === 'ERROR_RATE' && r.threshold > 100) invalid('threshold', 'Maximum is 100%');
  if (r.metric.endsWith('_COUNT') && !Number.isInteger(r.threshold))
    invalid('threshold', 'Expected an integer');
  if (r.metric.endsWith('_LATENCY') && r.threshold > 86400000)
    invalid('threshold', 'Maximum is 86400000 ms');
});
export const patchConfig = fields
  .partial()
  .extend({ version: integer(1, 2147483647) })
  .strict()
  .refine((v) => Object.keys(v).length > 1);
export const configFromRule = fields.strip();
export const scopeSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
});
export const ruleId = z.string().uuid();
const page = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const listQuery = page
  .extend({
    state: z.nativeEnum(AlertState).optional(),
    severity: z.nativeEnum(AlertSeverity).optional(),
    enabled: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();
export const eventQuery = page.extend({ type: z.nativeEnum(AlertEventType).optional() }).strict();
export const evaluationQuery = page
  .extend({ outcome: z.nativeEnum(AlertOutcome).optional() })
  .strict();
