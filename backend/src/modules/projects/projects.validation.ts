import { EnvironmentType } from '@prisma/client';
import { z } from 'zod';
import { slugSchema } from '../workspaces/workspaces.validation';

export const createProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Project name must be at least 2 characters')
    .max(120, 'Project name must be at most 120 characters'),
  slug: slugSchema.optional(),
  description: z.string().trim().max(500, 'Description must be at most 500 characters').optional(),
});

export const updateProjectSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Project name must be at least 2 characters')
      .max(120, 'Project name must be at most 120 characters')
      .optional(),
    slug: slugSchema.optional(),
    description: z
      .string()
      .trim()
      .max(500, 'Description must be at most 500 characters')
      .nullable()
      .optional(),
  })
  .refine(
    (data) => data.name !== undefined || data.slug !== undefined || data.description !== undefined,
    { message: 'At least one field must be provided' },
  );

export const createEnvironmentSchema = z.object({
  type: z.enum([EnvironmentType.DEVELOPMENT, EnvironmentType.STAGING, EnvironmentType.PRODUCTION]),
});
