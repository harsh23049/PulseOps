import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../infrastructure/database/prisma';
import { hasPermission, type WorkspacePermission } from '../modules/workspaces/workspaces.rbac';
import { AppError } from '../utils/AppError';

const uuidSchema = z.string().uuid();

export function authorizeWorkspace(permission: WorkspacePermission) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
        return;
      }

      const rawWorkspaceId = req.params.workspaceId;
      const parsedId = uuidSchema.safeParse(rawWorkspaceId);
      if (!parsedId.success) {
        next(new AppError('Invalid workspace ID', 400, 'INVALID_WORKSPACE_ID'));
        return;
      }

      const workspaceId = parsedId.data;

      const [workspace, membership] = await Promise.all([
        prisma.workspace.findUnique({
          where: { id: workspaceId },
          select: { id: true, archivedAt: true },
        }),
        prisma.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId,
            },
          },
          select: { id: true, role: true },
        }),
      ]);

      if (!workspace) {
        next(new AppError('Workspace not found', 404, 'WORKSPACE_NOT_FOUND'));
        return;
      }

      if (workspace.archivedAt !== null) {
        next(new AppError('Workspace has been archived', 403, 'WORKSPACE_ARCHIVED'));
        return;
      }

      if (!membership) {
        next(new AppError('You do not have access to this workspace', 403, 'FORBIDDEN'));
        return;
      }

      if (!hasPermission(membership.role, permission)) {
        next(
          new AppError(
            'You do not have permission to perform this action',
            403,
            'INSUFFICIENT_PERMISSIONS',
          ),
        );
        return;
      }

      req.workspaceContext = {
        workspaceId,
        role: membership.role,
        memberId: membership.id,
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}
