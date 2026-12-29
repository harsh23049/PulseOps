import { InvestigationPanel } from './InvestigationPanel';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '../../components/layout/AppShell';
import { apiClient } from '../../lib/axios';
import { extractApiErrorMessage } from '../auth/services/authApi';
import { workspacesApi } from '../workspaces/services/workspacesApi';
import { projectsApi } from '../projects/services/projectsApi';
import type { WorkspaceMember, WorkspacePermission } from '../workspaces/types/workspace.types';
import {
  useIncidents,
  type Incident,
  type Entry,
  type Collection,
  type Evidence,
} from './incidentApi';

const panel = 'rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4';
const field =
  'rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm text-slate-200 max-w-full';
const button =
  'rounded-lg bg-emerald-400/10 px-3 py-2 text-sm font-medium text-emerald-300 hover:bg-emerald-400/20 disabled:opacity-40';
const levels = ['INFO', 'WARNING', 'CRITICAL'];
const stamp = (date: string) => new Date(date).toLocaleString();
function Failure({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-rose-300">
      {extractApiErrorMessage(error, 'Unable to load incidents. Check workspace access.')}
    </p>
  );
}
function Pager({
  page,
  setPage,
  data,
}: {
  page: number;
  setPage: (n: number) => void;
  data: { limit: number; total: number };
}) {
  return page === 1 && data.total <= data.limit ? null : (
    <div className="flex items-center gap-3 text-sm">
      <button className={button} disabled={page === 1} onClick={() => setPage(page - 1)}>
        Previous
      </button>
      Page {page}
      <button
        className={button}
        disabled={page * data.limit >= data.total}
        onClick={() => setPage(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
function Condition({ item: i }: { item: Incident }) {
  const env = (i.healthCheck ?? i.rule!).environment;
  return (
    <div className="space-y-2 text-sm text-slate-400">
      <div className="flex flex-wrap gap-3 font-semibold">
        <span className={i.severity === 'CRITICAL' ? 'text-rose-300' : 'text-amber-300'}>
          {i.severity}
        </span>
        <span className="text-slate-200">{i.status}</span>
        {i.conditionActive ? (
          <span className="text-rose-300">
            {i.status === 'RESOLVED' ? 'Resolved while still firing' : 'Condition active'}
          </span>
        ) : i.recoveredAt ? (
          <span className="text-emerald-300">Recovered {stamp(i.recoveredAt)}</span>
        ) : (
          <span>Monitoring reset</span>
        )}
      </div>
      <p>
        {env.project.name} / {env.type} · {i.source.replace('_', ' ')} ·{' '}
        {i.assignee?.user.name ?? 'Unassigned'}
      </p>
      <p>Detected {stamp(i.detectedAt)}</p>
    </div>
  );
}
type Props = { path: string; members: WorkspaceMember[] };
function Overview({ path, members, workspaceId }: Props & { workspaceId: string }) {
  const [page, setPage] = useState(1);
  const [filters, set] = useState<Record<string, string>>({});
  const projects = useQuery({
    queryKey: ['incidents', 'projects', workspaceId],
    queryFn: () => projectsApi.list(workspaceId),
  });
  const params = Object.fromEntries(
    Object.entries(filters)
      .filter(([, v]) => v)
      .map(([k, v]) => [k, k === 'from' || k === 'to' ? new Date(v).toISOString() : v]),
  );
  const list = useIncidents<Collection<Incident>>(path, { ...params, page, limit: 10 });
  const summary = useIncidents<Record<string, number>>(path + '/summary', params);
  function change(key: string, value: string) {
    setPage(1);
    set({ ...filters, [key]: value, ...(key === 'projectId' ? { environmentId: '' } : {}) });
  }
  function select(key: string, label: string, options: [string, string][]) {
    return (
      <select
        className={field}
        aria-label={label}
        value={filters[key] ?? ''}
        onChange={(e) => change(key, e.target.value)}
      >
        <option value="">All {label.toLowerCase()}</option>
        {options.map(([v, text]) => (
          <option value={v} key={v}>
            {text}
          </option>
        ))}
      </select>
    );
  }
  const error = list.error || summary.error || projects.error;
  const options = projects.data ?? [];
  return (
    <>
      <h1 className="text-2xl font-semibold">Incidents</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Object.entries({
          OPEN: 'Open',
          ACKNOWLEDGED: 'Acknowledged',
          RESOLVED: 'Resolved',
          criticalActive: 'Critical active',
        }).map(([key, label]) => (
          <div key={key} className={panel}>
            <p className="text-sm text-slate-400">{label}</p>
            <strong className="text-3xl">{summary.data?.[key] ?? '–'}</strong>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {select(
          'status',
          'Statuses',
          ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'].map((v) => [v, v]),
        )}
        {select(
          'severity',
          'Severities',
          levels.map((v) => [v, v]),
        )}
        {select(
          'projectId',
          'Projects',
          options.map((p) => [p.id, p.name]),
        )}
        {select(
          'environmentId',
          'Environments',
          options
            .filter((p) => !filters.projectId || p.id === filters.projectId)
            .flatMap((p) =>
              p.environments.map((e) => [e.id, p.name + ' / ' + e.type] as [string, string]),
            ),
        )}
        {select(
          'assigneeId',
          'Assignees',
          members.map((m) => [m.id, m.name]),
        )}
        {select('source', 'Sources', [
          ['ALERT_RULE', 'Alert rule'],
          ['HEALTH_CHECK', 'Health check'],
        ])}
        {['from', 'to'].map((key) => (
          <label key={key} className="text-xs capitalize">
            {key}{' '}
            <input
              className={field}
              type="datetime-local"
              value={filters[key] ?? ''}
              onChange={(e) => change(key, e.target.value)}
            />
          </label>
        ))}
        <button
          className={button}
          onClick={() => {
            set({});
            setPage(1);
          }}
        >
          Clear filters
        </button>
      </div>
      <h2 className="font-semibold">Recent incidents</h2>
      {error ? (
        <Failure error={error} />
      ) : !list.data ? (
        'Loading incidents…'
      ) : (
        <>
          {!list.data.items.length && <p>No incidents match these filters.</p>}
          {list.data.items.map((i) => (
            <article className={panel} key={i.id}>
              <Link
                className="font-semibold text-emerald-300 hover:underline"
                to={path + '/' + i.id}
              >
                {i.title} <code className="text-xs text-slate-400">#{i.id.slice(0, 8)}</code>
              </Link>
              <Condition item={i} />
            </article>
          ))}
          <Pager page={page} setPage={setPage} data={list.data} />
        </>
      )}
    </>
  );
}
function History({ path, title, members }: Props & { title: string }) {
  const [page, setPage] = useState(1);
  const query = useIncidents<Collection<Entry>>(path, { page, limit: 10 });
  return (
    <section className={panel} aria-label={title}>
      <h2 className="font-semibold">{title}</h2>
      {query.error ? (
        <Failure error={query.error} />
      ) : !query.data ? (
        'Loading…'
      ) : (
        <>
          {!query.data.items.length && <p>No entries yet.</p>}
          {query.data.items.map((e) => (
            <div key={e.id} className="border-t border-slate-800 pt-3 text-sm">
              {'body' in e ? (
                <>
                  <strong>{e.authorName}</strong>
                  <p className="whitespace-pre-wrap break-words">{e.body}</p>
                </>
              ) : e.result ? (
                <p>
                  {e.type} · {e.result.failure ?? 'Healthy'} · HTTP {e.result.status ?? '—'} ·{' '}
                  {stamp(e.result.executedAt)}{' '}
                  {e.result.notificationSuppressed && '· Notification suppressed'}
                </p>
              ) : e.alertEvent ? (
                <p>
                  {e.type} · {e.alertEvent.evaluation.metric} {e.alertEvent.evaluation.value} ·{' '}
                  {stamp(e.alertEvent.evaluation.scheduledAt)}{' '}
                  {e.alertEvent.notificationSuppressed && '· Notification suppressed'}
                </p>
              ) : (
                <p>
                  {e.type.replaceAll('_', ' ')} · {e.actorName ?? 'System'}{' '}
                  {e.metadata.severity && '· ' + e.metadata.previous + ' → ' + e.metadata.severity}{' '}
                  {e.type === 'ASSIGNED' &&
                    (e.metadata.assigneeId
                      ? (members.find((m) => m.id === e.metadata.assigneeId)?.name ??
                        'Former member')
                      : '· Unassigned')}
                </p>
              )}
              <time className="text-xs text-slate-400">{stamp(e.createdAt)}</time>
            </div>
          ))}
          <Pager page={page} setPage={setPage} data={query.data} />
        </>
      )}
    </section>
  );
}
function Detail({ path, members, permissions }: Props & { permissions: WorkspacePermission[] }) {
  const query = useIncidents<Incident & { trigger: Evidence | null }>(path);
  const cache = useQueryClient();
  const [comment, setComment] = useState('');
  const [notes, setNotes] = useState('');
  const action = useMutation({
    mutationFn: ({ name, body }: { name: string; body: object }) =>
      apiClient.post(path + '/' + name, body),
    onSuccess: (_, v) => {
      if (v.name === 'comments') setComment('');
    },
    onSettled: () => cache.invalidateQueries({ queryKey: ['incidents'] }),
  });
  if (query.error) return <Failure error={query.error} />;
  if (!query.data) return <p>Loading incident…</p>;
  const i = query.data,
    source = i.healthCheck ?? i.rule!,
    e = i.trigger?.evaluation;
  const change = (name: string, data: object = {}) =>
    action.mutate({ name, body: { version: i.version, ...data } });
  return (
    <>
      <section className={panel}>
        <h1 className="text-2xl font-semibold">{i.title}</h1>
        <code className="break-all text-xs">{i.id}</code>
        <p>{i.description}</p>
        <Condition item={i} />
        <p>
          {i.healthCheck ? 'Health check' : 'Alert rule'} · {source.name}{' '}
          {source.archivedAt ? '(archived)' : !source.enabled ? '(disabled)' : ''}
        </p>
        <div className="rounded-lg bg-slate-950 p-4 text-sm">
          {i.healthTrigger && (
            <p>
              {i.healthTrigger.failure} · Expected HTTP {i.healthTrigger.expectedStatus} · Observed{' '}
              {i.healthTrigger.status ?? 'no response'} ·{' '}
              {i.healthTrigger.latencyMs?.toFixed(1) ?? '—'} ms
            </p>
          )}
          {e && (
            <>
              {e.metric} {e.operator} {e.threshold} · Observed {e.value} across {e.samples} requests
              <p className="text-slate-400">
                {stamp(e.windowStart)} – {stamp(e.scheduledAt)}
              </p>
            </>
          )}
        </div>
        {i.acknowledgedAt && <p>Acknowledged {stamp(i.acknowledgedAt)}</p>}
        {i.resolvedAt ? (
          <div>
            Resolved {stamp(i.resolvedAt)}
            <p className="whitespace-pre-wrap break-words">{i.resolutionNotes}</p>
          </div>
        ) : (
          <fieldset
            disabled={action.isPending}
            className="flex flex-wrap items-center gap-3 text-sm"
          >
            {permissions.includes('incident:manage') && (
              <>
                <label>
                  Assign to{' '}
                  <select
                    className={field}
                    value={i.assigneeId ?? ''}
                    onChange={(ev) => change('assign', { assigneeId: ev.target.value || null })}
                  >
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Severity{' '}
                  <select
                    className={field}
                    value={i.severity}
                    onChange={(ev) => change('severity', { severity: ev.target.value })}
                  >
                    {levels.map((l) => (
                      <option key={l}>{l}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {i.status === 'OPEN' && permissions.includes('incident:acknowledge') && (
              <button className={button} onClick={() => change('acknowledge')}>
                Acknowledge
              </button>
            )}
            {permissions.includes('incident:resolve') && (
              <>
                <textarea
                  className={field}
                  aria-label="Resolution notes"
                  placeholder="Resolution notes"
                  maxLength={2000}
                  value={notes}
                  onChange={(ev) => setNotes(ev.target.value)}
                />
                <button
                  className={button}
                  onClick={() => change('resolve', { resolutionNotes: notes.trim() || undefined })}
                >
                  Resolve incident
                </button>
              </>
            )}
          </fieldset>
        )}
      </section>
      {action.error && <Failure error={action.error} />}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {permissions.includes('incident:comment') && (
            <div className={panel}>
              <textarea
                aria-label="Investigation note"
                className={field + ' w-full'}
                value={comment}
                onChange={(ev) => setComment(ev.target.value)}
                placeholder="Investigation note"
                maxLength={2000}
              />
              <button
                className={button}
                disabled={!comment.trim() || action.isPending}
                onClick={() => action.mutate({ name: 'comments', body: { body: comment } })}
              >
                Add comment
              </button>
            </div>
          )}
          <History title="Comments" members={members} path={path + '/comments'} />
          <History
            title={i.healthCheck ? 'Related observations' : 'Related alerts'}
            members={members}
            path={path + '/events'}
          />
        </div>
        <History title="Timeline" members={members} path={path + '/timeline'} />
      </div>
      <InvestigationPanel path={path} manage={permissions.includes('incident:manage')} />
    </>
  );
}
export function IncidentsPage() {
  const { workspaceId = '', incidentId } = useParams();
  const path = '/workspaces/' + workspaceId + '/incidents';
  const ws = useQuery({
    queryKey: ['incidents', 'access', workspaceId],
    queryFn: () => workspacesApi.getOne(workspaceId),
    retry: false,
  });
  const members = useQuery({
    queryKey: ['incidents', 'members', workspaceId],
    queryFn: () => workspacesApi.listMembers(workspaceId),
    retry: false,
  });
  return (
    <AppShell>
      {ws.error || members.error ? (
        <Failure error={ws.error || members.error} />
      ) : !ws.data || !members.data ? (
        'Loading workspace…'
      ) : !ws.data.permissions.includes('incident:read') ? (
        'Incident access denied'
      ) : incidentId ? (
        <>
          <Link className="text-emerald-300" to={path}>
            ← All incidents
          </Link>
          <Detail
            key={incidentId}
            path={path + '/' + incidentId}
            members={members.data}
            permissions={ws.data.permissions}
          />
        </>
      ) : (
        <Overview key={path} path={path} workspaceId={workspaceId} members={members.data} />
      )}
    </AppShell>
  );
}
