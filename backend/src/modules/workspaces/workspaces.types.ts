import type { WorkspaceRole } from '@prisma/client';
import type { WorkspacePermission } from './workspaces.rbac';

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
  currentUserRole: WorkspaceRole;
  permissions: readonly WorkspacePermission[];
}

export interface WorkspaceMemberDto {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: Date;
}

export interface WorkspaceInvitationDto {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  invitedBy: {
    id: string;
    name: string;
    email: string;
  };
}
