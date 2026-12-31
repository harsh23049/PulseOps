import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { AppShell } from '../../../components/layout/AppShell';
import { apiClient } from '../../../lib/axios';
import { useAuth } from '../../auth/context/AuthContext';
import { authApi, extractApiErrorMessage } from '../../auth/services/authApi';
import { RoleBadge } from '../../workspaces/components/RoleBadge';
import { workspacesApi } from '../../workspaces/services/workspacesApi';

interface HealthResponse {
  success: boolean;
  data: {
    status: string;
    service: string;
    environment: string;
    database: string;
    timestamp: string;
  };
}

const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Workspace name must be at least 2 characters')
    .max(120, 'Workspace name must be at most 120 characters'),
});

type CreateWorkspaceForm = z.infer<typeof createWorkspaceSchema>;

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [inviteToken, setInviteToken] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ['auth-me', user?.id],
    queryFn: authApi.getMe,
    enabled: Boolean(user),
  });

  const healthQuery = useQuery({
    queryKey: ['backend-health'],
    queryFn: async () => {
      const response = await apiClient.get<HealthResponse>('/health');
      return response.data.data;
    },
  });

  const workspacesQuery = useQuery({
    queryKey: ['workspaces'],
    queryFn: workspacesApi.listMy,
    enabled: Boolean(user),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateWorkspaceForm>({
    resolver: zodResolver(createWorkspaceSchema),
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateWorkspaceForm) => workspacesApi.create(values),
    onSuccess: (created) => {
      setCreateError(null);
      reset();
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      navigate(`/workspaces/${created.id}/projects`);
    },
    onError: (err) => {
      setCreateError(extractApiErrorMessage(err, 'Failed to create workspace'));
    },
  });

  const acceptInviteMutation = useMutation({
    mutationFn: (token: string) => workspacesApi.acceptInvitation(token),
    onSuccess: (ws) => {
      setInviteError(null);
      setInviteToken('');
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      navigate(`/workspaces/${ws.id}/projects`);
    },
    onError: (err) => {
      setInviteError(extractApiErrorMessage(err, 'Unable to accept invitation'));
    },
  });

  const activeUser = profileQuery.data ?? user;

  return (
    <AppShell
      onVerifySession={() => void profileQuery.refetch()}
      isVerifyingSession={profileQuery.isFetching}
    >
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
        <h1 className="text-xl font-semibold text-white">
          Welcome, {activeUser?.name ?? 'Developer'}
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Choose a workspace or create one to connect your first API.{' '}
          <Link className="text-emerald-300 underline" to="/account">
            Manage account and verify email
          </Link>
        </p>

        <dl className="mt-5 grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-slate-950 p-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">Email</dt>
            <dd className="mt-0.5 font-medium text-slate-200">{activeUser?.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">User ID</dt>
            <dd className="mt-0.5 truncate font-mono text-xs text-slate-300">{activeUser?.id}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Session Verification</dt>
            <dd className="mt-0.5 text-emerald-400">
              {profileQuery.isError ? 'Failed' : 'Active'}
            </dd>
          </div>
        </dl>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Your Workspaces</h2>
            <span className="text-xs text-slate-400">
              {workspacesQuery.data?.length ?? 0} active
            </span>
          </div>

          {workspacesQuery.isLoading && (
            <p className="mt-4 text-sm text-slate-400">Loading workspaces...</p>
          )}
          {workspacesQuery.isError && (
            <p className="mt-4 text-sm text-rose-400">
              {extractApiErrorMessage(workspacesQuery.error, 'Failed to load workspaces')}
            </p>
          )}
          {workspacesQuery.data && workspacesQuery.data.length === 0 && (
            <p className="mt-4 rounded-lg border border-dashed border-slate-800 p-4 text-sm text-slate-400">
              No workspaces yet. Create your first workspace to start monitoring APIs.
            </p>
          )}

          {workspacesQuery.data && workspacesQuery.data.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950">
              {workspacesQuery.data.map((ws) => (
                <li key={ws.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-medium text-white">{ws.name}</span>
                      <RoleBadge role={ws.currentUserRole} />
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">{ws.slug}</p>
                  </div>
                  <Link
                    to={`/workspaces/${ws.id}/projects`}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 hover:bg-slate-800"
                  >
                    Open
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
            <h2 className="text-base font-semibold text-white">Create Workspace</h2>
            <form
              onSubmit={handleSubmit((v) => createMutation.mutate(v))}
              className="mt-4 space-y-3"
              noValidate
            >
              {createError && (
                <p role="alert" className="text-xs text-rose-400">
                  {createError}
                </p>
              )}
              <div>
                <label htmlFor="ws-name" className="block text-xs font-medium text-slate-300">
                  Workspace Name
                </label>
                <input
                  id="ws-name"
                  type="text"
                  {...register('name')}
                  placeholder="Acme Technologies"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                {errors.name && <p className="mt-1 text-xs text-rose-400">{errors.name.message}</p>}
              </div>
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {createMutation.isPending ? 'Creating...' : 'Create workspace'}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
            <h2 className="text-base font-semibold text-white">Accept Invitation</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (inviteToken.trim()) {
                  acceptInviteMutation.mutate(inviteToken.trim());
                }
              }}
              className="mt-3 space-y-3"
            >
              {inviteError && (
                <p role="alert" className="text-xs text-rose-400">
                  {inviteError}
                </p>
              )}
              <input
                type="text"
                aria-label="Invitation token"
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="Paste invitation token"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={acceptInviteMutation.isPending || !inviteToken.trim()}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                {acceptInviteMutation.isPending ? 'Joining...' : 'Join workspace'}
              </button>
            </form>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
        <h2 className="text-sm font-medium text-slate-300">Backend Health</h2>
        {healthQuery.isLoading && (
          <p className="mt-2 text-xs text-slate-400">Checking /api/v1/health...</p>
        )}
        {healthQuery.isError && <p className="mt-2 text-xs text-amber-400">Backend unreachable.</p>}
        {healthQuery.data && (
          <dl className="mt-3 grid grid-cols-2 gap-4 rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-slate-500">Service</dt>
              <dd className="mt-0.5 text-slate-200">{healthQuery.data.service}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Database</dt>
              <dd className="mt-0.5 capitalize text-emerald-400">{healthQuery.data.database}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Environment</dt>
              <dd className="mt-0.5 text-slate-200">{healthQuery.data.environment}</dd>
            </div>
          </dl>
        )}
      </section>
    </AppShell>
  );
}
