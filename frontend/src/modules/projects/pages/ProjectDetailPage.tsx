import { Connect } from '../../Connect';
import { useLocation } from 'react-router-dom';
import { HealthChecks } from '../../health-checks/HealthChecks';
import { AlertRules } from '../../alerts/AlertRules';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AppShell } from '../../../components/layout/AppShell';
import { extractApiErrorMessage } from '../../auth/services/authApi';
import { ProjectMonitoringSection } from '../../monitoring/components/ProjectMonitoringSection';
import { RoleBadge } from '../../workspaces/components/RoleBadge';
import { workspacesApi } from '../../workspaces/services/workspacesApi';
import { projectsApi } from '../services/projectsApi';

export function ProjectDetailPage() {
  const { workspaceId = '', projectId = '' } = useParams<{
    workspaceId: string;
    projectId: string;
  }>();
  return (
    <ProjectView key={workspaceId + projectId} workspaceId={workspaceId} projectId={projectId} />
  );
}

function ProjectView({ workspaceId, projectId }: { workspaceId: string; projectId: string }) {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const queryClient = useQueryClient();

  const [selectedEnvId, setSelectedEnvId] = useState<string>('');
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [keyName, setKeyName] = useState('');
  const [revealedRawKey, setRevealedRawKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const disclosure = useRef(0);
  function selectEnvironment(id: string) {
    if (id === selectedEnvId) return;
    disclosure.current++;
    setRevealedRawKey(null);
    setSelectedEnvId(id);
  }

  const wsQuery = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => workspacesApi.getOne(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const projectQuery = useQuery({
    queryKey: ['project', workspaceId, projectId],
    queryFn: () => projectsApi.getOne(workspaceId, projectId),
    enabled: Boolean(workspaceId) && Boolean(projectId),
  });

  useEffect(() => {
    if (projectQuery.data) {
      setEditName(projectQuery.data.name);
      setEditDescription(projectQuery.data.description ?? '');
      if (projectQuery.data.environments.length > 0) {
        const prod = projectQuery.data.environments.find((e) => e.type === 'PRODUCTION');
        const initial = prod?.id ?? projectQuery.data.environments[0]!.id;
        setSelectedEnvId((current) => current || initial);
      }
    }
  }, [projectQuery.data]);

  useEffect(() => {
    if (selectedEnvId && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [selectedEnvId, hash]);
  const canUpdateProject = wsQuery.data?.permissions.includes('project:update') ?? false;
  const canArchiveProject = wsQuery.data?.permissions.includes('project:archive') ?? false;
  const canManageKeys = wsQuery.data?.permissions.includes('api_key:manage') ?? false;

  const keysQuery = useQuery({
    queryKey: ['api-keys', workspaceId, projectId, selectedEnvId],
    queryFn: () => projectsApi.listApiKeys(workspaceId, projectId, selectedEnvId),
    enabled: Boolean(workspaceId) && Boolean(projectId) && Boolean(selectedEnvId) && canManageKeys,
  });

  const updateProjectMutation = useMutation({
    mutationFn: () =>
      projectsApi.update(workspaceId, projectId, {
        name: editName.trim(),
        description: editDescription.trim() || null,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['project', workspaceId, projectId] });
      void queryClient.invalidateQueries({ queryKey: ['projects', workspaceId] });
    },
    onError: (err) => setErrorMsg(extractApiErrorMessage(err, 'Failed to update project')),
  });

  const archiveProjectMutation = useMutation({
    mutationFn: () => projectsApi.archive(workspaceId, projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects', workspaceId] });
      navigate(`/workspaces/${workspaceId}/projects`, { replace: true });
    },
    onError: (err) => setErrorMsg(extractApiErrorMessage(err, 'Failed to archive project')),
  });

  // Only keep secrets in this view. Never return them into the mutation cache.
  async function reveal(request: Promise<{ rawKey: string }>) {
    const generation = ++disclosure.current;
    setRevealedRawKey(null);
    const { rawKey } = await request;
    if (generation === disclosure.current) {
      setRevealedRawKey(rawKey);
      setErrorMsg(null);
      setKeyName('');
    }
    void queryClient.invalidateQueries({
      queryKey: ['api-keys', workspaceId, projectId, selectedEnvId],
    });
  }
  const createKeyMutation = useMutation({
    mutationFn: () =>
      reveal(
        projectsApi.createApiKey(workspaceId, projectId, selectedEnvId, { name: keyName.trim() }),
      ),
    onError: (err) => setErrorMsg(extractApiErrorMessage(err, 'Failed to create API key')),
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (keyId: string) => {
      disclosure.current++;
      setRevealedRawKey(null);
      return projectsApi.revokeApiKey(workspaceId, projectId, selectedEnvId, keyId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['api-keys', workspaceId, projectId, selectedEnvId],
      });
    },
    onError: (err) => setErrorMsg(extractApiErrorMessage(err, 'Failed to revoke API key')),
  });

  const rotateKeyMutation = useMutation({
    mutationFn: (keyId: string) =>
      reveal(projectsApi.rotateApiKey(workspaceId, projectId, selectedEnvId, keyId)),
    onError: (err) => setErrorMsg(extractApiErrorMessage(err, 'Failed to rotate API key')),
  });

  const project = projectQuery.data;
  const workspace = wsQuery.data;

  return (
    <AppShell>
      {projectQuery.isLoading && <p className="text-sm text-slate-400">Loading project...</p>}
      {projectQuery.isError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-300"
        >
          {extractApiErrorMessage(projectQuery.error, 'Unable to load project')}
        </div>
      )}

      {project && workspace && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <Link
                to={`/workspaces/${workspaceId}/projects`}
                className="text-xs text-slate-400 hover:text-slate-200"
              >
                ← Back to projects
              </Link>
              <h1 className="mt-1 text-xl font-semibold text-white">{project.name}</h1>
              <p className="font-mono text-xs text-slate-500">{project.slug}</p>
            </div>
            <RoleBadge role={workspace.currentUserRole} />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
            >
              {errorMsg}
            </div>
          )}

          {canManageKeys && revealedRawKey && (
            <div
              role="status"
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-emerald-200"
            >
              <div className="flex items-center justify-between">
                <p className="font-semibold">New API Key Created (shown only once)</p>
                <button
                  type="button"
                  onClick={() => setRevealedRawKey(null)}
                  className="text-xs text-emerald-300 hover:underline"
                >
                  Dismiss
                </button>
              </div>
              <p className="mt-1 text-xs text-emerald-300/80">
                Copy this secret now. PulseOps stores only a cryptographic hash and cannot display
                it again.
              </p>
              <code className="mt-2 block break-all rounded-lg bg-slate-950 p-3 font-mono text-xs text-emerald-300">
                {revealedRawKey}
              </code>
            </div>
          )}

          {selectedEnvId && canManageKeys && (
            <Connect
              key={'connect' + selectedEnvId}
              ws={workspaceId}
              project={projectId}
              environment={selectedEnvId}
              hasKey={
                !!keysQuery.data?.some(
                  (k) => !k.revokedAt && (!k.expiresAt || Date.parse(k.expiresAt) > Date.now()),
                )
              }
            />
          )}
          <div id="monitoring" />
          <ProjectMonitoringSection
            workspaceId={workspaceId}
            projectId={projectId}
            environments={project.environments}
            selectedEnvId={selectedEnvId}
            onSelectEnvId={selectEnvironment}
          />

          <div id="uptime" />
          {selectedEnvId && (
            <HealthChecks
              key={'checks' + selectedEnvId}
              environmentId={selectedEnvId}
              workspaceId={workspaceId}
              projectId={projectId}
              manage={!!wsQuery.data?.permissions.includes('check:manage')}
            />
          )}
          <div id="alerts" />
          {selectedEnvId && (
            <AlertRules
              key={selectedEnvId}
              environmentId={selectedEnvId}
              projectId={projectId}
              workspaceId={workspaceId}
              manage={!!wsQuery.data?.permissions.includes('alert:manage')}
            />
          )}
          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
            <h2 className="text-base font-semibold text-white">Environments &amp; API Keys</h2>

            <div className="mt-4 flex flex-wrap gap-2">
              {project.environments.map((envItem) => (
                <button
                  key={envItem.id}
                  type="button"
                  onClick={() => selectEnvironment(envItem.id)}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs transition ${
                    selectedEnvId === envItem.id
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {envItem.type}
                </button>
              ))}
            </div>

            {!canManageKeys ? (
              <p className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs text-slate-400">
                Only workspace Admins and Owners can view or manage environment API keys.
              </p>
            ) : (
              <div className="mt-5 space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (keyName.trim()) createKeyMutation.mutate();
                  }}
                  className="flex flex-wrap items-center gap-3"
                >
                  <input
                    type="text"
                    aria-label="API key name"
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="Key name (e.g. prod-api-ingest)"
                    className="min-w-[240px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                  <button
                    type="submit"
                    disabled={createKeyMutation.isPending || !keyName.trim()}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {createKeyMutation.isPending ? 'Generating...' : 'Generate API key'}
                  </button>
                </form>

                {keysQuery.isLoading ? (
                  <p className="text-xs text-slate-400">Loading keys...</p>
                ) : keysQuery.data && keysQuery.data.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-800 p-4 text-xs text-slate-400">
                    No API keys generated for this environment yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950">
                    {(keysQuery.data ?? []).map((key) => (
                      <li
                        key={key.id}
                        className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
                      >
                        <div>
                          <div className="flex items-center gap-2.5">
                            <span className="text-sm font-medium text-white">{key.name}</span>
                            <code className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs text-slate-300">
                              {key.keyPrefix}...
                            </code>
                            {key.revokedAt ? (
                              <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                                Revoked
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Created {new Date(key.createdAt).toLocaleString()}
                          </p>
                        </div>

                        {!key.revokedAt && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => rotateKeyMutation.mutate(key.id)}
                              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                            >
                              Rotate
                            </button>
                            <button
                              type="button"
                              onClick={() => revokeKeyMutation.mutate(key.id)}
                              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                            >
                              Revoke
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          {(canUpdateProject || canArchiveProject) && (
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
              <h2 className="text-base font-semibold text-white">Project Settings</h2>
              <div className="mt-4 max-w-md space-y-3">
                <input
                  type="text"
                  aria-label="Project name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={!canUpdateProject}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <input
                  type="text"
                  aria-label="Project description"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  disabled={!canUpdateProject}
                  placeholder="Description"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <div className="flex items-center gap-3">
                  {canUpdateProject && (
                    <button
                      type="button"
                      onClick={() => updateProjectMutation.mutate()}
                      disabled={updateProjectMutation.isPending}
                      className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                    >
                      Save project
                    </button>
                  )}
                  {canArchiveProject && (
                    <button
                      type="button"
                      onClick={() => archiveProjectMutation.mutate()}
                      disabled={archiveProjectMutation.isPending}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                    >
                      Archive project
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
