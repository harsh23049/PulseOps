export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export type WorkspacePermission =
  | 'workspace:read'
  | 'workspace:update'
  | 'workspace:archive'
  | 'project:read'
  | 'project:create'
  | 'project:update'
  | 'project:archive'
  | 'environment:manage'
  | 'incident:manage'
  | 'knowledge:manage'
  | 'check:manage'
  | 'alert:manage'
  | 'api_key:manage'
  | 'member:invite'
  | 'member:remove'
  | 'member:change_role'
  | 'ownership:transfer'
  | 'incident:read'
  | 'incident:acknowledge'
  | 'incident:comment'
  | 'incident:resolve';

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  currentUserRole: WorkspaceRole;
  permissions: WorkspacePermission[];
}

export interface WorkspaceMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  invitedBy: {
    id: string;
    name: string;
    email: string;
  };
}
