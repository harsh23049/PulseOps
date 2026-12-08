import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router-dom';
import { z } from 'zod';
import { AppShell } from '../../../components/layout/AppShell';
import { extractApiErrorMessage } from '../../auth/services/authApi';
import { projectsApi } from '../../projects/services/projectsApi';
import { RoleBadge } from '../../workspaces/components/RoleBadge';
import { workspacesApi } from '../../workspaces/services/workspacesApi';

const createProjectSchema = z.object({
  name: z.string().trim().min(2, 'Project name must be at least 2 characters').max(120),
  description: z.string().trim().max(500).optional(),
});

type CreateProjectForm = z.infer<typeof createProjectSchema>;

export function WorkspaceProjectsPage() {
  const { workspaceId = '' } = useParams<{ workspaceId: string }>();
  const queryClient = useQueryClient();
  const [createError, setCreateError] = useState<string | null>(null);

  const wsQuery = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => workspacesApi.getOne(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const projectsQuery = useQuery({
    queryKey: ['projects', workspaceId],
    queryFn: () => projectsApi.list(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateProjectForm>({
    resolver: zodResolver(createProjectSchema),
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateProjectForm) => projectsApi.create(workspaceId, values),
    onSuccess: () => {
      setCreateError(null);
      reset();
      void queryClient.invalidateQueries({ queryKey: ['projects', workspaceId] });
    },
    onError: (err) => setCreateError(extractApiErrorMessage(err, 'Failed to create project')),
  });

  const workspace = wsQuery.data;
  const canCreateProject = workspace?.permissions.includes('project:create') ?? false;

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
              <h1 className="text-xl font-semibold text-white">{workspace.name} — Projects</h1>
              <p className="mt-1 text-sm text-slate-400">
                Services monitored in this workspace with isolated environments and API keys.
              </p>
            </div>
            <RoleBadge role={workspace.currentUserRole} />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 lg:col-span-2">
              <h2 className="text-base font-semibold text-white">Projects</h2>
              {projectsQuery.isLoading && (
                <p className="mt-3 text-sm text-slate-400">Loading projects...</p>
              )}
              {projectsQuery.data && projectsQuery.data.length === 0 && (
                <p className="mt-4 rounded-lg border border-dashed border-slate-800 p-4 text-sm text-slate-400">
                  No projects yet.
                </p>
              )}
              {projectsQuery.data && projectsQuery.data.length > 0 && (
                <ul className="mt-4 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950">
                  {projectsQuery.data.map((proj) => (
                    <li key={proj.id} className="flex items-center justify-between px-4 py-3.5">
                      <div>
                        <p className="font-medium text-white">{proj.name}</p>
                        {proj.description && (
                          <p className="mt-0.5 text-xs text-slate-400">{proj.description}</p>
                        )}
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {proj.environments.map((envItem) => (
                            <span
                              key={envItem.id}
                              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300"
                            >
                              {envItem.type}
                            </span>
                          ))}
                        </div>
                      </div>
                      <Link
                        to={`/workspaces/${workspaceId}/projects/${proj.id}`}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        Manage
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {canCreateProject ? (
              <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
                <h2 className="text-base font-semibold text-white">New Project</h2>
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
                    <label htmlFor="proj-name" className="block text-xs text-slate-300">
                      Project Name
                    </label>
                    <input
                      id="proj-name"
                      type="text"
                      {...register('name')}
                      placeholder="Payment Service"
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    />
                    {errors.name && (
                      <p className="mt-1 text-xs text-rose-400">{errors.name.message}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="proj-desc" className="block text-xs text-slate-300">
                      Description (optional)
                    </label>
                    <input
                      id="proj-desc"
                      type="text"
                      {...register('description')}
                      placeholder="Handles checkout & Stripe webhooks"
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={createMutation.isPending}
                    className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {createMutation.isPending ? 'Creating...' : 'Create project'}
                  </button>
                </form>
              </section>
            ) : (
              <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
                <h2 className="text-base font-semibold text-white">Read-Only Access</h2>
                <p className="mt-2 text-xs text-slate-400">
                  Members can view projects and environments, but only Admins and Owners can create
                  or modify projects.
                </p>
              </section>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
