import { useEffect } from 'react';
import { Link, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '../components/layout/AppShell';
import { apiClient } from '../lib/axios';
import { projectsApi } from './projects/services/projectsApi';
import { extractApiErrorMessage } from './auth/services/authApi';
type Summary = {
  projects: number;
  environments: number;
  requests: number;
  errors: number;
  average: number | null;
  p95: number | null;
  p99: number | null;
  incidents: number;
  critical: number;
  alerts: number;
  samples: number;
  uptime: number | null;
  rules: number;
  checks: number;
  received: boolean;
  notices: { id: string; title: string; createdAt: string }[];
  runs: {
    id: string;
    incidentId: string;
    incident: { title: string };
    status: string;
    createdAt: string;
  }[];
  usage: {
    attempts: number;
    dispatches: number;
    reported: number;
    input: number;
    output: number;
    charged: number;
    limit: number;
    reservation: number;
  } | null;
};
export function useSummary(ws: string, hours = '24', projectId?: string, environmentId?: string) {
  return useQuery({
    queryKey: ['summary', ws, hours, projectId, environmentId],
    queryFn: async () =>
      (
        await apiClient.get('/workspaces/' + ws + '/overview', {
          params: { hours, projectId, environmentId, setup: environmentId ? 1 : undefined },
        })
      ).data.data as Summary,
    refetchInterval: (q) => (environmentId ? (q.state.data?.received ? false : 10000) : 60000),
    retry: false,
  });
}
const ms = (v: number | null) => (v === null ? 'No samples' : v.toFixed(1) + ' ms');
export default function Overview() {
  const { workspaceId: ws = '' } = useParams();
  const [params, set] = useSearchParams();
  const { hash } = useLocation();
  const projectId = params.get('projectId') || undefined,
    hours = params.get('hours') || '24';
  const projects = useQuery({ queryKey: ['projects', ws], queryFn: () => projectsApi.list(ws) });
  const { data: s, error, refetch } = useSummary(ws, hours, projectId);
  const base = '/workspaces/' + ws;
  const target = base + '/projects' + (projectId ? '/' + projectId : '');
  useEffect(() => {
    if (hash && s) document.getElementById('investigations')?.scrollIntoView();
  }, [hash, !!s]);
  return (
    <AppShell>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1 className="text-2xl font-semibold">Overview</h1>
        </div>
        <div className="flex gap-2">
          <select
            className="field"
            aria-label="Project filter"
            value={projectId ?? ''}
            onChange={(e) => set(e.target.value ? { projectId: e.target.value, hours } : { hours })}
          >
            <option value="">All projects</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            className="field"
            aria-label="Time window"
            value={hours}
            onChange={(e) => set({ projectId: projectId ?? '', hours: e.target.value })}
          >
            <option value="1">Last hour</option>
            <option value="24">Last 24 hours</option>
            <option value="168">Last 7 days</option>
          </select>
        </div>
      </div>
      {error ? (
        <div role="alert">
          {extractApiErrorMessage(error)}{' '}
          <button className="secondary" onClick={() => refetch()}>
            Retry
          </button>
        </div>
      ) : !s ? (
        <p className="panel animate-pulse">Loading overview…</p>
      ) : (
        <>
          {!s.requests && (
            <section className="panel">
              <h2 className="font-semibold">
                {s.projects ? 'No telemetry in this window' : 'Create your first project'}
              </h2>
              <Link className="text-emerald-300" to={target}>
                Connect a service →
              </Link>
            </section>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {(
              [
                ['Requests', s.requests || 'No samples', target + '#monitoring'],
                [
                  'HTTP 5xx rate',
                  s.requests ? ((100 * s.errors) / s.requests).toFixed(2) + '%' : 'No samples',
                  target + '#monitoring',
                ],
                ['Mean latency', ms(s.average), target + '#monitoring'],
                ['p95 latency', ms(s.p95), target + '#monitoring'],
                ['Active alerts', s.alerts, target + '#alerts'],
                ['Unresolved incidents', s.incidents, base + '/incidents'],
                ['Critical unresolved', s.critical, base + '/incidents'],
                [
                  'Observed uptime',
                  s.uptime === null ? 'No probes' : s.uptime.toFixed(2) + '%',
                  target + '#uptime',
                ],
              ] as const
            ).map(([k, v, to]) => (
              <Link key={k} to={to} className="panel hover:border-emerald-400">
                <span className="text-sm text-slate-300">{k}</span>
                <p
                  className={
                    'mt-2 text-2xl font-semibold ' +
                    (k === 'Critical unresolved' && s.critical ? 'text-rose-300' : '')
                  }
                >
                  {v}
                </p>
              </Link>
            ))}
          </div>
          <p className="text-sm text-slate-400">
            <Link to={base + '/projects'}>
              {s.projects} projects · {s.environments} environments
            </Link>{' '}
            · p99 {ms(s.p99)} · {s.samples} eligible probes. Uptime reflects observations only.
            Alert and incident counts are current.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <section id="investigations" className="panel space-y-3">
              <h2 className="font-semibold">AI investigations</h2>
              {!s.runs.length && <p>No investigations in this window.</p>}
              {s.runs.map((r) => (
                <Link
                  key={r.id}
                  className="block text-sm text-emerald-300"
                  to={base + '/incidents/' + r.incidentId}
                >
                  {r.incident.title} · {r.status}
                </Link>
              ))}
              <Link className="secondary" to={base + '/incidents'}>
                Inspect incidents
              </Link>
              {s.usage && (
                <p className="text-sm text-slate-300">
                  Workspace · rolling 24h · {s.usage.attempts} attempts · {s.usage.dispatches}{' '}
                  provider dispatches · {s.usage.reported} usage reports · {s.usage.input} input /{' '}
                  {s.usage.output} output tokens · {s.usage.charged} of {s.usage.limit} tokens used
                  or reserved
                </p>
              )}
            </section>
            <section className="panel space-y-3">
              <h2 className="font-semibold">Workspace notifications</h2>
              {!s.notices.length && <p>No recent updates.</p>}
              {s.notices.map((n) => (
                <p
                  key={n.id}
                  className="flex justify-between gap-3 border-t border-slate-800 pt-2 text-sm"
                >
                  {n.title}
                  <time>{new Date(n.createdAt).toLocaleString()}</time>
                </p>
              ))}
            </section>
          </div>
        </>
      )}
    </AppShell>
  );
}
