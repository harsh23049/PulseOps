import type { WorkspaceRole } from '@prisma/client';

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

const OWNER_PERMISSIONS: readonly WorkspacePermission[] = [
  'workspace:read',
  'workspace:update',
  'workspace:archive',
  'project:read',
  'project:create',
  'project:update',
  'project:archive',
  'environment:manage',
  'incident:manage',
  'knowledge:manage',
  'check:manage',
  'alert:manage',
  'api_key:manage',
  'member:invite',
  'member:remove',
  'member:change_role',
  'ownership:transfer',
  'incident:read',
  'incident:acknowledge',
  'incident:comment',
  'incident:resolve',
];

const ADMIN_PERMISSIONS: readonly WorkspacePermission[] = [
  'workspace:read',
  'project:read',
  'project:create',
  'project:update',
  'project:archive',
  'environment:manage',
  'incident:manage',
  'knowledge:manage',
  'check:manage',
  'alert:manage',
  'api_key:manage',
  'member:invite',
  'member:remove',
  'member:change_role',
  'incident:read',
  'incident:acknowledge',
  'incident:comment',
];

const MEMBER_PERMISSIONS: readonly WorkspacePermission[] = [
  'workspace:read',
  'project:read',
  'incident:read',
  'incident:acknowledge',
  'incident:comment',
];

export const ROLE_PERMISSIONS: Record<WorkspaceRole, readonly WorkspacePermission[]> = {
  OWNER: OWNER_PERMISSIONS,
  ADMIN: ADMIN_PERMISSIONS,
  MEMBER: MEMBER_PERMISSIONS,
};

export function hasPermission(role: WorkspaceRole, permission: WorkspacePermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function getPermissionsForRole(role: WorkspaceRole): readonly WorkspacePermission[] {
  return ROLE_PERMISSIONS[role];
}
