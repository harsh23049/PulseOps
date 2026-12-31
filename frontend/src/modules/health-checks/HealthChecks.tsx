import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LineChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiClient } from '../../lib/axios';
import { extractApiErrorMessage } from '../auth/services/authApi';

const numbers = [
  ['expectedStatus', 'Expected status', 200, 200, 599],
  ['timeoutMs', 'Timeout (ms)', 3000, 250, 30000],
  ['intervalSeconds', 'Interval (seconds)', 60, 2, 86400],
  ['failureCount', 'Failures to confirm', 3, 1, 100],
  ['recoveryCount', 'Successes to recover', 2, 1, 100],
  ['cooldownSeconds', 'Cooldown (seconds)', 300, 0, 86400],
] as const;
type Result = {
  id: string;
  executedAt: string;
  status: number | null;
  latencyMs: number | null;
  failure: string | null;
  state: string;
  success: boolean;
  skipped: number;
  version: number;
};
type Stats = {
  completed: number;
  successful: number;
  failed: number;
  blocked: number;
  episodes: number;
  missing: number;
  uptime: number | null;
  coverage: number | null;
  p95: number | null;
  average: number | null;
  lastSuccess: string | null;
  lastFailure: string | null;
};
type Check = Record<(typeof numbers)[number][0], number> & {
  id: string;
  name: string;
  description: string | null;
  method: string;
  url: string;
  state: string;
  version: number;
  enabled: boolean;
  severity: string;
  lastCheckedAt: string | null;
  results: Result[];
  analytics: Stats;
};
type Related = { id: string; title: string; status: string };
type Page<T> = { items: T[]; total: number; limit: number };
type List = Page<Check> & {
  limits: { intervalSeconds: number; timeoutMs: number };
  recent: Related[];
  states: { state: string; _count: number }[];
};
const button =
  'rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-slate-800 disabled:opacity-40';
const field =
  'block rounded-lg bg-slate-950 border border-slate-700 p-2 text-slate-100 text-sm w-full mt-1';
const stamp = (value: string | null) => (value ? new Date(value).toLocaleString() : '—');
const duration = (value?: number | null) => (value == null ? '—' : value.toFixed(1) + ' ms');
const percent = (value: number | null) =>
  value == null ? 'No observations' : value.toFixed(2) + '%';
const states = ['UP', 'DOWN', 'DEGRADED', 'UNKNOWN', 'BLOCKED', 'DISABLED'];
function useData<T>(url: string, params: object) {
  return useQuery({
    queryKey: ['checks', url, params],
    queryFn: async () => (await apiClient.get<{ data: T }>(url, { params })).data.data,
    retry: false,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  });
}
function Pager({
  page,
  set,
  data,
}: {
  page: number;
  set: (n: number) => void;
  data: { total: number; limit: number };
}) {
  if (page === 1 && data.total <= data.limit) return null;
  return (
    <div className="flex gap-3 items-center">
      <button className={button} disabled={page === 1} onClick={() => set(page - 1)}>
        Previous
      </button>{' '}
      Page {page}{' '}
      <button
        className={button}
        disabled={page * data.limit >= data.total}
        onClick={() => set(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
function IncidentLinks({ workspace, items }: { workspace: string; items: Related[] }) {
  return (
    <div className="flex flex-wrap gap-3 text-xs">
      {items.length
        ? items.map((i) => (
            <Link
              key={i.id}
              className="text-emerald-300 hover:underline"
              to={workspace + '/incidents/' + i.id}
            >
              {i.title} #{i.id.slice(0, 8)} · {i.status}
            </Link>
          ))
        : 'No related incidents.'}
    </div>
  );
}
function Detail({
  path,
  range,
  workspace,
  stats: s,
}: {
  path: string;
  range: string;
  workspace: string;
  stats: Stats;
}) {
  const [page, setPage] = useState(1);
  const [related, setRelated] = useState(1);
  const results = useData<Page<Result>>(path + '/results', { range, page, limit: 20 });
  const incidents = useData<Page<Related>>(path + '/incidents', { page: related, limit: 5 });
  const items = results.data?.items ?? [];
  return (
    <div className="space-y-4 text-sm text-slate-300">
      <div className="grid gap-3 md:grid-cols-2">
        <p>
          {s.completed} completed · {s.successful} successful · {s.failed} failed · {s.episodes}{' '}
          downtime episodes
        </p>
        <p>
          Coverage {percent(s.coverage)} · {s.missing} missing or due · {s.blocked} blocked
        </p>
        <p>
          Average {duration(s.average)} · P95 {duration(s.p95)}
        </p>
        <p>
          Last success {stamp(s.lastSuccess)} · Last failure {stamp(s.lastFailure)}
        </p>
      </div>
      <h4 className="font-semibold">Observation history</h4>
      {results.error ? (
        <p role="alert">{extractApiErrorMessage(results.error)}</p>
      ) : results.isPending ? (
        'Loading observations…'
      ) : !items.length ? (
        'No results in this window.'
      ) : (
        <>
          <div className="flex gap-1 flex-wrap" aria-label="Availability history">
            {[...items].reverse().map((r) => (
              <span
                key={r.id}
                title={stamp(r.executedAt) + ' · ' + (r.failure ?? 'Success')}
                className={
                  'h-5 flex-1 rounded-sm ' +
                  (r.success
                    ? 'bg-emerald-400'
                    : r.failure === 'POLICY'
                      ? 'bg-slate-500'
                      : 'bg-rose-400')
                }
              />
            ))}
          </div>
          <p className="text-xs">
            Oldest to newest on this page · Green success · Red failure · Gray blocked
          </p>
          <p>Response time (ms)</p>
          <div className="h-44 min-w-0" aria-label="Response time chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={[...items].reverse().map((r) => ({
                  time: new Date(r.executedAt).toLocaleTimeString(),
                  ms: r.status === null ? null : r.latencyMs,
                }))}
              >
                <XAxis dataKey="time" fontSize={11} />
                <YAxis width={48} fontSize={11} />
                <Tooltip contentStyle={{ background: '#020617' }} />
                <Line dataKey="ms" stroke="#34d399" isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  {['Executed', 'State', 'HTTP', 'Outcome', 'Elapsed', 'Skipped', 'Version'].map(
                    (label) => (
                      <th className="py-2 pr-3" key={label}>
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} className="border-t border-slate-800">
                    <td className="py-2">{stamp(r.executedAt)}</td>
                    <td>{r.state}</td>
                    <td>{r.status ?? '—'}</td>
                    <td>{r.failure ?? 'Success'}</td>
                    <td>{duration(r.latencyMs)}</td>
                    <td>{r.skipped}</td>
                    <td>{r.version}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {results.data && <Pager page={page} set={setPage} data={results.data} />}
      <h4>Related incidents</h4>
      {incidents.error ? (
        <p role="alert">{extractApiErrorMessage(incidents.error)}</p>
      ) : incidents.data ? (
        <>
          <IncidentLinks workspace={workspace} items={incidents.data.items} />
          <Pager data={incidents.data} page={related} set={setRelated} />
        </>
      ) : (
        'Loading incidents…'
      )}
    </div>
  );
}
function Editor({
  limits,
  item,
  save,
  cancel,
  pending,
}: {
  limits: List['limits'];
  item: Check | null;
  save: (body: object) => void;
  cancel: () => void;
  pending: boolean;
}) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    save({
      ...Object.fromEntries(data),
      ...Object.fromEntries(numbers.map(([k]) => [k, Number(data.get(k))])),
      enabled: data.has('enabled'),
      version: item?.version,
    });
  }
  return (
    <form onSubmit={submit}>
      <fieldset
        disabled={pending}
        className="grid gap-3 rounded-xl border border-slate-700 p-4 text-xs text-slate-400 sm:grid-cols-2 lg:grid-cols-3"
      >
        <label>
          Check name
          <input className={field} name="name" required maxLength={100} defaultValue={item?.name} />
        </label>
        <label className="sm:col-span-2">
          Target URL
          <input
            className={field}
            type="url"
            name="url"
            placeholder="https://example.com/health"
            required
            maxLength={2048}
            defaultValue={item?.url}
          />
          Public HTTP or HTTPS only. Omit credentials, queries and fragments.
        </label>
        <label>
          Description
          <input
            className={field}
            name="description"
            maxLength={500}
            defaultValue={item?.description ?? ''}
          />
        </label>
        <label>
          Method
          <select className={field} name="method" defaultValue={item?.method}>
            <option>GET</option>
            <option>HEAD</option>
          </select>
        </label>
        <label>
          Check severity
          <select className={field} name="severity" defaultValue={item?.severity ?? 'WARNING'}>
            {['INFO', 'WARNING', 'CRITICAL'].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        {numbers.map(([key, label, value, min, max]) => (
          <label key={key}>
            {label}
            <input
              className={field}
              type="number"
              name={key}
              required
              min={key === 'intervalSeconds' ? limits.intervalSeconds : min}
              max={key === 'timeoutMs' ? limits.timeoutMs : max}
              defaultValue={
                item?.[key] ??
                (key === 'timeoutMs'
                  ? Math.min(value, limits.timeoutMs)
                  : key === 'intervalSeconds'
                    ? Math.max(value, limits.intervalSeconds)
                    : value)
              }
            />
          </label>
        ))}
        <label>
          <input type="checkbox" name="enabled" defaultChecked={item?.enabled ?? true} /> Enabled
        </label>
        <button className={button}>Save check</button>
        <button type="button" className={button} onClick={cancel}>
          Cancel
        </button>
      </fieldset>
    </form>
  );
}
export function HealthChecks({
  workspaceId,
  projectId,
  environmentId,
  manage,
}: {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  manage: boolean;
}) {
  const workspace = '/workspaces/' + workspaceId;
  const path =
    workspace + '/projects/' + projectId + '/environments/' + environmentId + '/health-checks';
  const cache = useQueryClient();
  const [editor, edit] = useState<Check | null>();
  const [expanded, expand] = useState('');
  const [range, setRange] = useState('24h');
  const [page, setPage] = useState(1);
  const [state, setState] = useState('');
  const query = useData<List>(path, { range, page, limit: 10, state: state || undefined });
  const data = query.data;
  const change = useMutation({
    mutationFn: ({ id, body }: { id?: string; body?: object }) =>
      apiClient.request({
        url: id ? path + '/' + id : path,
        method: !id ? 'POST' : body ? 'PATCH' : 'DELETE',
        data: body,
      }),
    onSuccess: async () => {
      edit(undefined);
      setPage(1);
      await Promise.all(
        ['checks', 'incidents'].map((key) => cache.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
  return (
    <section
      aria-label="Health checks"
      className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/70 p-6"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto font-semibold">Health checks</h2>
        <select
          aria-label="Check state"
          className={button + ' bg-slate-950'}
          value={state}
          onChange={(e) => {
            setState(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All states</option>
          {states.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label="Uptime window"
          value={range}
          className={button + ' bg-slate-950'}
          onChange={(e) => setRange(e.target.value)}
        >
          {['1h', '24h', '7d', '30d'].map((v) => (
            <option value={v} key={v}>
              Last {v}
            </option>
          ))}
        </select>
        {manage && (
          <button
            className={button}
            onClick={() => {
              change.reset();
              edit(null);
            }}
          >
            New check
          </button>
        )}
      </div>
      {manage && data && editor !== undefined && (
        <Editor
          limits={data.limits}
          key={editor?.id ?? 'new'}
          item={editor}
          save={(body) => change.mutate({ body, id: editor?.id })}
          cancel={() => {
            edit(undefined);
            change.reset();
          }}
          pending={change.isPending}
        />
      )}
      {change.error && (
        <p role="alert" className="text-rose-300">
          {extractApiErrorMessage(change.error)}
        </p>
      )}
      {query.error ? (
        <p role="alert">{extractApiErrorMessage(query.error)}</p>
      ) : !data ? (
        'Loading checks…'
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 md:grid-cols-7">
            {['Total', ...states].map((s) => (
              <div key={s} className="rounded-lg bg-slate-950 p-3">
                <p className="text-xs text-slate-400">{s}</p>
                <strong className="text-lg">
                  {s === 'Total'
                    ? data.states.reduce((sum, g) => sum + g._count, 0)
                    : (data.states.find((g) => g.state === s)?._count ?? 0)}
                </strong>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400">
            Observed availability counts successful checks among eligible observations. Blocked and
            missing checks are excluded.
          </p>
          {!data.items.length && <p>No health checks match this view.</p>}
          {data.items.map((c) => (
            <article key={c.id} className="space-y-3 border-t border-slate-800 pt-4">
              <div className="flex flex-wrap gap-3 items-center">
                <h3 className="font-semibold">{c.name}</h3>
                <strong
                  className={
                    c.state === 'UP'
                      ? 'text-emerald-300'
                      : c.state === 'DOWN'
                        ? 'text-rose-300'
                        : 'text-amber-300'
                  }
                >
                  {c.state}
                </strong>
                <span className="ml-auto text-sm">
                  Observed availability · {percent(c.analytics.uptime)}
                </span>
              </div>
              <p className="break-all text-xs text-slate-400">
                {c.method} {c.url} · HTTP {c.expectedStatus} · Every {c.intervalSeconds}s · Last
                check {stamp(c.lastCheckedAt)} ·{' '}
                {duration(c.results[0]?.version === c.version ? c.results[0].latencyMs : null)}
              </p>
              {c.state === 'BLOCKED' && (
                <p className="text-amber-300">
                  Blocked by policy. Use a public HTTP or HTTPS target. Check DNS, redirects,
                  interval and timeout. Private network addresses are restricted.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button className={button} onClick={() => expand(expanded === c.id ? '' : c.id)}>
                  {expanded === c.id ? 'Hide details' : 'Check details'}
                </button>
                {manage && (
                  <>
                    <button
                      className={button}
                      onClick={() => {
                        change.reset();
                        edit(c);
                      }}
                    >
                      Edit check
                    </button>
                    <button
                      className={button}
                      disabled={change.isPending}
                      onClick={() =>
                        change.mutate({
                          id: c.id,
                          body: { enabled: !c.enabled, version: c.version },
                        })
                      }
                    >
                      {c.enabled ? 'Disable check' : 'Enable check'}
                    </button>
                    <button
                      className={button}
                      disabled={change.isPending}
                      onClick={() => {
                        if (confirm('Archive this check and stop scheduling?'))
                          change.mutate({ id: c.id });
                      }}
                    >
                      Archive check
                    </button>
                  </>
                )}
              </div>
              {expanded === c.id && (
                <Detail
                  range={range}
                  key={range}
                  stats={c.analytics}
                  workspace={workspace}
                  path={path + '/' + c.id}
                />
              )}
            </article>
          ))}
          <Pager page={page} data={data} set={setPage} />
          <h3 className="text-sm font-medium">Recent downtime incidents</h3>
          <IncidentLinks workspace={workspace} items={data.recent} />
        </>
      )}
    </section>
  );
}
