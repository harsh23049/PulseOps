import { InvestigationSettings, type Config } from '../../InvestigationSettings';
import { apiClient } from '../../../lib/axios';
import { useSummary } from '../../Overview';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { AppShell } from '../../../components/layout/AppShell';
import { extractApiErrorMessage } from '../../auth/services/authApi';
import { RoleBadge } from '../components/RoleBadge';
import { workspacesApi } from '../services/workspacesApi';

const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lowercase letters, numbers, and hyphens only'),
});

type UpdateWorkspaceForm = z.infer<typeof updateWorkspaceSchema>;

export function WorkspaceSettingsPage() {
  const { workspaceId = '' } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const aiPath = '/workspaces/' + workspaceId + '/investigation-settings';
  const summary = useSummary(workspaceId);
  const ai = useQuery({
    queryKey: [aiPath],
    queryFn: async () =>
      (await apiClient.get(aiPath)).data.data as { enabled: boolean; config: Config },
    retry: false,
  });
  const updateAI = useMutation({
    mutationFn: (data: object) => apiClient.put(aiPath, data),
    onSuccess: async () => {
      await ai.refetch();
      await summary.refetch();
    },
  });
  const wsQuery = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => workspacesApi.getOne(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UpdateWorkspaceForm>({
    resolver: zodResolver(updateWorkspaceSchema),
  });

  useEffect(() => {
    if (wsQuery.data) {
      reset({ name: wsQuery.data.name, slug: wsQuery.data.slug });
    }
  }, [wsQuery.data, reset]);

  const updateMutation = useMutation({
    mutationFn: (values: UpdateWorkspaceForm) => workspacesApi.update(workspaceId, values),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback('Workspace settings updated.');
      void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
    },
    onError: (err) => {
      setFeedback(null);
      setErrorMsg(extractApiErrorMessage(err, 'Failed to update workspace'));
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => workspacesApi.archive(workspaceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      navigate('/dashboard', { replace: true });
    },
    onError: (err) => {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to archive workspace'));
    },
  });

  const workspace = wsQuery.data;
  const canUpdate = workspace?.permissions.includes('workspace:update') ?? false;
  const canArchive = workspace?.permissions.includes('workspace:archive') ?? false;

  return (
    <AppShell>
      {wsQuery.isLoading && <p className="text-sm text-slate-400">Loading workspace...</p>}
      {wsQuery.isError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-300"
        >
          {extractApiErrorMessage(wsQuery.error, 'Unable to load workspace')}
        </div>
      )}

      {workspace && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-semibold text-white">{workspace.name} — Settings</h1>
              <p className="mt-1 text-sm text-slate-400">Manage workspace details and lifecycle.</p>
            </div>
            <RoleBadge role={workspace.currentUserRole} />
          </div>

          {workspace.permissions.includes('incident:manage') && (
            <section className="panel space-y-3 text-sm">
              <h2 className="text-base font-semibold">AI and usage</h2>
              {ai.error ? (
                <p role="alert">Settings unavailable</p>
              ) : (
                ai.data && (
                  <>
                    <p>
                      {ai.data.enabled
                        ? 'Provider configured'
                        : 'AI configuration required. Ask your operator to enable the provider.'}
                    </p>
                    <InvestigationSettings
                      config={ai.data.config}
                      save={(data) => updateAI.mutate(data)}
                    />
                    {updateAI.error ? (
                      <p role="alert">{extractApiErrorMessage(updateAI.error)}</p>
                    ) : (
                      updateAI.isSuccess && <p>Settings saved</p>
                    )}
                  </>
                )
              )}
              {summary.data?.usage && (
                <p>
                  {summary.data.usage.charged} of {summary.data.usage.limit} tokens used or reserved
                  over 24 hours. Each dispatch requires {summary.data.usage.reservation} available
                  tokens.
                </p>
              )}
            </section>
          )}
          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
            <h2 className="text-base font-semibold text-white">General</h2>
            {!canUpdate && (
              <p className="mt-2 text-xs text-amber-300">
                Only workspace Owners can update workspace settings.
              </p>
            )}
            <form
              onSubmit={handleSubmit((v) => updateMutation.mutate(v))}
              className="mt-4 max-w-md space-y-4"
            >
              {feedback && <p className="text-xs text-emerald-400">{feedback}</p>}
              {errorMsg && (
                <p role="alert" className="text-xs text-rose-400">
                  {errorMsg}
                </p>
              )}
              <div>
                <label htmlFor="settings-ws-name" className="block text-xs text-slate-300">
                  Workspace Name
                </label>
                <input
                  id="settings-ws-name"
                  disabled={!canUpdate}
                  {...register('name')}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white disabled:opacity-50"
                />
                {errors.name && <p className="mt-1 text-xs text-rose-400">{errors.name.message}</p>}
              </div>
              <div>
                <label htmlFor="settings-ws-slug" className="block text-xs text-slate-300">
                  Slug
                </label>
                <input
                  id="settings-ws-slug"
                  disabled={!canUpdate}
                  {...register('slug')}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white disabled:opacity-50"
                />
                {errors.slug && <p className="mt-1 text-xs text-rose-400">{errors.slug.message}</p>}
              </div>
              {canUpdate && (
                <button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {updateMutation.isPending ? 'Saving...' : 'Save changes'}
                </button>
              )}
            </form>
          </section>

          {canArchive && (
            <section className="rounded-xl border border-rose-500/30 bg-rose-950/15 p-6">
              <h2 className="text-base font-semibold text-rose-300">Danger Zone</h2>
              <p className="mt-1 text-sm text-slate-400">
                Archiving a workspace blocks all access, project updates, and API key ingestion
                while preserving historical data.
              </p>
              <button
                type="button"
                onClick={() =>
                  confirm('Archive this workspace and remove access for all members?') &&
                  archiveMutation.mutate()
                }
                disabled={archiveMutation.isPending}
                className="mt-4 rounded-lg bg-rose-500/20 px-4 py-2 text-sm font-medium text-rose-300 ring-1 ring-rose-500/40 hover:bg-rose-500/30 disabled:opacity-60"
              >
                {archiveMutation.isPending ? 'Archiving...' : 'Archive workspace'}
              </button>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
