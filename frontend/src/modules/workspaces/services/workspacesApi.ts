import { apiClient } from '../../../lib/axios';
import type { ApiSuccessEnvelope } from '../../auth/types/auth.types';
import type {
  WorkspaceInvitation,
  WorkspaceMember,
  WorkspaceRole,
  WorkspaceSummary,
} from '../types/workspace.types';

export const workspacesApi = {
  async listMy(): Promise<WorkspaceSummary[]> {
    const res =
      await apiClient.get<ApiSuccessEnvelope<{ workspaces: WorkspaceSummary[] }>>('/workspaces');
    return res.data.data.workspaces;
  },

  async getOne(workspaceId: string): Promise<WorkspaceSummary> {
    const res = await apiClient.get<ApiSuccessEnvelope<{ workspace: WorkspaceSummary }>>(
      `/workspaces/${workspaceId}`,
    );
    return res.data.data.workspace;
  },

  async create(payload: { name: string; slug?: string }): Promise<WorkspaceSummary> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ workspace: WorkspaceSummary }>>(
      '/workspaces',
      payload,
    );
    return res.data.data.workspace;
  },

  async update(
    workspaceId: string,
    payload: { name?: string; slug?: string },
  ): Promise<WorkspaceSummary> {
    const res = await apiClient.patch<ApiSuccessEnvelope<{ workspace: WorkspaceSummary }>>(
      `/workspaces/${workspaceId}`,
      payload,
    );
    return res.data.data.workspace;
  },

  async archive(workspaceId: string): Promise<void> {
    await apiClient.post(`/workspaces/${workspaceId}/archive`);
  },

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const res = await apiClient.get<ApiSuccessEnvelope<{ members: WorkspaceMember[] }>>(
      `/workspaces/${workspaceId}/members`,
    );
    return res.data.data.members;
  },

  async changeMemberRole(
    workspaceId: string,
    memberId: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceMember> {
    const res = await apiClient.patch<ApiSuccessEnvelope<{ member: WorkspaceMember }>>(
      `/workspaces/${workspaceId}/members/${memberId}/role`,
      { role },
    );
    return res.data.data.member;
  },

  async removeMember(workspaceId: string, memberId: string): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/members/${memberId}`);
  },

  async transferOwnership(workspaceId: string, targetUserId: string): Promise<void> {
    await apiClient.post(`/workspaces/${workspaceId}/ownership/transfer`, { targetUserId });
  },

  async listInvitations(workspaceId: string): Promise<WorkspaceInvitation[]> {
    const res = await apiClient.get<ApiSuccessEnvelope<{ invitations: WorkspaceInvitation[] }>>(
      `/workspaces/${workspaceId}/invitations`,
    );
    return res.data.data.invitations;
  },

  async inviteMember(
    workspaceId: string,
    payload: { email: string; role: 'ADMIN' | 'MEMBER' },
  ): Promise<{ invitation: WorkspaceInvitation; devInviteToken?: string }> {
    const res = await apiClient.post<
      ApiSuccessEnvelope<{ invitation: WorkspaceInvitation; devInviteToken?: string }>
    >(`/workspaces/${workspaceId}/invitations`, payload);
    return res.data.data;
  },

  async revokeInvitation(workspaceId: string, invitationId: string): Promise<void> {
    await apiClient.delete(`/workspaces/${workspaceId}/invitations/${invitationId}`);
  },

  async acceptInvitation(token: string): Promise<WorkspaceSummary> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ workspace: WorkspaceSummary }>>(
      '/workspaces/invitations/accept',
      { token },
    );
    return res.data.data.workspace;
  },
};
