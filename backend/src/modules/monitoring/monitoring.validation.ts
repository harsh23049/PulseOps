import { z } from 'zod';

export const monitoringRangeSchema = z.enum(['1h', '24h', '7d', '30d']).default('24h');

export const monitoringOverviewQuerySchema = z.object({
  environmentId: z.string().uuid('environmentId must be a valid UUID'),
  range: monitoringRangeSchema,
});

export const monitoringPaginatedQuerySchema = z.object({
  environmentId: z.string().uuid('environmentId must be a valid UUID'),
  range: monitoringRangeSchema,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
