import { WorkspaceRole } from '@prisma/client';
import { z } from 'zod';

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters')
  .max(100, 'Slug must be at most 100 characters')
  .regex(slugRegex, 'Slug may only contain lowercase letters, numbers, and hyphens');

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Workspace name must be at least 2 characters')
    .max(120, 'Workspace name must be at most 120 characters'),
  slug: slugSchema.optional(),
});

export const updateWorkspaceSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Workspace name must be at least 2 characters')
      .max(120, 'Workspace name must be at most 120 characters')
      .optional(),
    slug: slugSchema.optional(),
  })
  .refine((data) => data.name !== undefined || data.slug !== undefined, {
    message: 'At least one field (name or slug) must be provided',
  });

export const inviteMemberSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email address')
    .max(255, 'Email must be at most 255 characters'),
  role: z.enum([WorkspaceRole.ADMIN, WorkspaceRole.MEMBER]).default(WorkspaceRole.MEMBER),
});

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(1, 'Invitation token is required'),
});

export const changeMemberRoleSchema = z.object({
  role: z.enum([WorkspaceRole.OWNER, WorkspaceRole.ADMIN, WorkspaceRole.MEMBER]),
});

export const transferOwnershipSchema = z.object({
  targetUserId: z.string().uuid('targetUserId must be a valid UUID'),
});

export const uuidParamSchema = z.string().uuid('Invalid UUID parameter');
