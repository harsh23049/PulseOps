import { z } from 'zod';

export const createApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'API key name must be at least 2 characters')
    .max(100, 'API key name must be at most 100 characters'),
  expiresInDays: z.coerce.number().int().positive().max(365).optional(),
});

export const rotateApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'API key name must be at least 2 characters')
    .max(100, 'API key name must be at most 100 characters')
    .optional(),
  expiresInDays: z.coerce.number().int().positive().max(365).optional(),
});
