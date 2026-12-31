import { apiClient } from '../../../lib/axios';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useParams } from 'react-router-dom';
import { z } from 'zod';
import { AppShell } from '../../../components/layout/AppShell';
import { useAuth } from '../../auth/context/AuthContext';
import { extractApiErrorMessage } from '../../auth/services/authApi';
import { RoleBadge } from '../components/RoleBadge';
import { workspacesApi } from '../services/workspacesApi';
import type { WorkspaceRole } from '../types/workspace.types';

const inviteSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  role: z.enum(['ADMIN', 'MEMBER']),
});

type InviteForm = z.infer<typeof inviteSchema>;

export function WorkspaceMembersPage() {
  const { workspaceId = '' } = useParams<{ workspaceId: string }>();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [inviteSecret, setInviteSecret] = useState<{ scope: string; value?: string }>();
  const devToken = inviteSecret?.scope === workspaceId ? inviteSecret?.value : undefined;
  const [transferTargetId, setTransferTargetId] = useState('');

  const wsQuery = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => workspacesApi.getOne(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const membersQuery = useQuery({
    queryKey: ['workspace-members', workspaceId],
    queryFn: () => workspacesApi.listMembers(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const canInvite = wsQuery.data?.permissions.includes('member:invite') ?? false;
  const canChangeRole = wsQuery.data?.permissions.includes('member:change_role') ?? false;
  const canRemove = wsQuery.data?.permissions.includes('member:remove') ?? false;
  const canTransfer = wsQuery.data?.permissions.includes('ownership:transfer') ?? false;
  const currentRole = wsQuery.data?.currentUserRole;

  const invitationsQuery = useQuery({
    queryKey: ['workspace-invitations', workspaceId],
    queryFn: () => workspacesApi.listInvitations(workspaceId),
    enabled: Boolean(workspaceId) && canInvite,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InviteForm>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: '', role: 'MEMBER' },
  });

  const inviteMutation = useMutation({
    mutationFn: (values: InviteForm) => workspacesApi.inviteMember(workspaceId, values),
    onSuccess: (res) => {
      setActionError(null);
      setInviteSecret({ scope: workspaceId, value: res.devInviteToken });
      reset({ email: '', role: 'MEMBER' });
      void queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] });
    },
    onError: (err) => {
      setActionError(extractApiErrorMessage(err, 'Failed to send invitation'));
    },
  });

  const resend = useMutation({
    mutationFn: (id: string) =>
      apiClient.post('/workspaces/' + workspaceId + '/invitations/' + id + '/resend'),
    onError: (e) => setActionError(extractApiErrorMessage(e)),
    onSuccess: () => setActionError(null),
  });
  const revokeInviteMutation = useMutation({
    mutationFn: (invitationId: string) => workspacesApi.revokeInvitation(workspaceId, invitationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] });
    },
    onError: (err) => setActionError(extractApiErrorMessage(err, 'Failed to revoke invitation')),
  });

  const roleMutation = useMutation({
    mutationFn: (params: { memberId: string; role: WorkspaceRole }) =>
      workspacesApi.changeMemberRole(workspaceId, params.memberId, params.role),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] });
    },
    onError: (err) => setActionError(extractApiErrorMessage(err, 'Failed to update member role')),
  });

  const removeMutation = useMutation({
    mutationFn: (memberId: string) => workspacesApi.removeMember(workspaceId, memberId),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] });
    },
    onError: (err) => setActionError(extractApiErrorMessage(err, 'Failed to remove member')),
  });

  const transferMutation = useMutation({
    mutationFn: (targetUserId: string) =>
      workspacesApi.transferOwnership(workspaceId, targetUserId),
    onSuccess: () => {
      setActionError(null);
      setTransferTargetId('');
      void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      void queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] });
    },
    onError: (err) => setActionError(extractApiErrorMessage(err, 'Failed to transfer ownership')),
  });

  const members = membersQuery.data ?? [];
  const otherMembers = members.filter((m) => m.userId !== user?.id);

  return (
    <AppShell>
      {wsQuery.data && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-semibold text-white">{wsQuery.data.name} — Members</h1>
              <p className="mt-1 text-sm text-slate-400">
                Manage workspace access, invitations, and role assignments.
              </p>
            </div>
            <RoleBadge role={wsQuery.data.currentUserRole} />
          </div>

          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
            >
              {actionError}
            </div>
          )}

          {devToken && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-200">
              <p className="font-semibold">Development Invitation Token (shown once):</p>
              <code className="mt-1 block break-all rounded bg-slate-950 p-2 font-mono text-emerald-300">
                {devToken}
              </code>
            </div>
          )}

          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
            <h2 className="text-base font-semibold text-white">Active Members</h2>
            {membersQuery.isLoading ? (
              <p className="mt-3 text-sm text-slate-400">Loading members...</p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950">
                {members.map((member) => {
                  const canManageTarget =
                    currentRole === 'OWNER'
                      ? member.role !== 'OWNER'
                      : currentRole === 'ADMIN'
                        ? member.role === 'MEMBER'
                        : false;

                  return (
                    <li
                      key={member.id}
                      className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
                    >
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-medium text-white">{member.name}</span>
                          <RoleBadge role={member.role} />
                        </div>
                        <p className="text-xs text-slate-400">{member.email}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        {canChangeRole && canManageTarget && (
                          <select
                            aria-label={`Role for ${member.email}`}
                            value={member.role}
                            onChange={(e) =>
                              roleMutation.mutate({
                                memberId: member.id,
                                role: e.target.value as WorkspaceRole,
                              })
                            }
                            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200"
                          >
                            <option value="MEMBER">MEMBER</option>
                            <option value="ADMIN">ADMIN</option>
                          </select>
                        )}
                        {canRemove && canManageTarget && (
                          <button
                            type="button"
                            onClick={() =>
                              confirm('Remove ' + member.email + ' from this workspace?') &&
                              removeMutation.mutate(member.id)
                            }
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {canInvite && (
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
                <h2 className="text-base font-semibold text-white">Invite Member</h2>
                <form
                  onSubmit={handleSubmit((v) => inviteMutation.mutate(v))}
                  className="mt-4 space-y-3"
                  noValidate
                >
                  <div>
                    <label htmlFor="invite-email" className="block text-xs text-slate-300">
                      Email
                    </label>
                    <input
                      id="invite-email"
                      type="email"
                      {...register('email')}
                      placeholder="teammate@company.com"
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    />
                    {errors.email && (
                      <p className="mt-1 text-xs text-rose-400">{errors.email.message}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="invite-role" className="block text-xs text-slate-300">
                      Role
                    </label>
                    <select
                      id="invite-role"
                      {...register('role')}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    >
                      <option value="MEMBER">MEMBER</option>
                      {currentRole === 'OWNER' && <option value="ADMIN">ADMIN</option>}
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={inviteMutation.isPending}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {inviteMutation.isPending ? 'Sending...' : 'Send invitation'}
                  </button>
                </form>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
                <h2 className="text-base font-semibold text-white">Pending Invitations</h2>
                {invitationsQuery.data && invitationsQuery.data.length === 0 && (
                  <p className="mt-3 text-xs text-slate-400">No pending invitations.</p>
                )}
                {invitationsQuery.data && invitationsQuery.data.length > 0 && (
                  <ul className="mt-3 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950">
                    {invitationsQuery.data.map((inv) => (
                      <li key={inv.id} className="flex items-center justify-between px-3.5 py-2.5">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-white">{inv.email}</span>
                            <RoleBadge role={inv.role} />
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Expires {new Date(inv.expiresAt).toLocaleDateString()}
                          </p>
                        </div>
                        {(currentRole === 'OWNER' || inv.role === 'MEMBER') && (
                          <button
                            type="button"
                            className="secondary"
                            disabled={resend.isPending}
                            onClick={() => resend.mutate(inv.id)}
                          >
                            {resend.isSuccess && resend.variables === inv.id
                              ? 'Email queued'
                              : 'Resend'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            confirm('Revoke this invitation?') &&
                            revokeInviteMutation.mutate(inv.id)
                          }
                          className="text-xs text-rose-400 hover:text-rose-300"
                        >
                          Revoke
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {canTransfer && otherMembers.length > 0 && (
            <section className="rounded-xl border border-amber-500/30 bg-amber-950/10 p-6">
              <h2 className="text-base font-semibold text-amber-300">Transfer Ownership</h2>
              <p className="mt-1 text-xs text-slate-400">
                Promote another workspace member to Owner. Your role will become Admin.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <select
                  aria-label="New owner"
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  <option value="">Select member...</option>
                  {otherMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name} ({m.email})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!transferTargetId || transferMutation.isPending}
                  onClick={() =>
                    confirm('Transfer workspace ownership?') &&
                    transferMutation.mutate(transferTargetId)
                  }
                  className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  Transfer ownership
                </button>
              </div>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
