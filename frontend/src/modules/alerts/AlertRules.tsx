import { Link } from 'react-router-dom';
import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../lib/axios';
import { extractApiErrorMessage } from '../auth/services/authApi';

const metrics = {
  ERROR_RATE: '5xx error rate (%)',
  ERROR_COUNT: '5xx errors',
  REQUEST_COUNT: 'Requests',
  AVG_LATENCY: 'Average latency (ms)',
  P95_LATENCY: 'P95 latency (ms)',
  P99_LATENCY: 'P99 latency (ms)',
};
const operators = { GT: '>', GTE: '≥', LT: '<', LTE: '≤' };
const numbers = [
  ['windowSeconds', 'Window (seconds)', 5, 86400, 300],
  ['frequencySeconds', 'Frequency (seconds)', 5, 3600, 60],
  ['minSamples', 'Minimum samples', 1, 1000000, 1],
  ['breachCount', 'Breaches to fire', 1, 100, 1],
  ['recoveryCount', 'Healthy checks to recover', 1, 100, 1],
  ['cooldownSeconds', 'Cooldown (seconds)', 0, 86400, 300],
] as const;
type Condition = {
  metric: keyof typeof metrics;
  operator: keyof typeof operators;
  threshold: number;
};
type Rule = Condition &
  Record<(typeof numbers)[number][0], number> & {
    id: string;
    version: number;
    name: string;
    description: string | null;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    enabled: boolean;
    active: boolean;
    state: string;
    lastValue: number | null;
    lastEvaluatedAt: string | null;
    nextEvaluationAt: string | null;
  };
type Evaluation = Condition & {
  id: string;
  version: number;
  scheduledAt: string;
  outcome: string;
  samples: number;
  value: number | null;
  state: string;
};
type AlertEvent = {
  timelineEntry: { incidentId: string } | null;
  id: string;
  type: string;
  notificationSuppressed: boolean;
  evaluation: Evaluation;
};
type Page<T> = { items: T[]; total: number };
async function getPage<T>(path: string, page: number, limit: number) {
  return (await apiClient.get<{ data: Page<T> }>(path, { params: { page, limit } })).data.data;
}
const button =
  'rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-100 hover:border-emerald-400 disabled:opacity-40';
const input = 'mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-white';
function stamp(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—';
}
function condition(r: Condition) {
  return metrics[r.metric] + ' ' + operators[r.operator] + ' ' + r.threshold;
}

function RuleEditor({
  rule,
  save,
  cancel,
  busy,
}: {
  rule: Rule | null;
  save: (body: Record<string, unknown>) => void;
  cancel: () => void;
  busy: boolean;
}) {
  const [metric, setMetric] = useState(rule?.metric ?? 'ERROR_RATE');
  const [problem, setProblem] = useState('');
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (Number(form.get('frequencySeconds')) > Number(form.get('windowSeconds'))) {
      setProblem('Frequency must fit within the evaluation window.');
      return;
    }
    setProblem('');
    save({
      name: String(form.get('name')).trim(),
      description: form.get('description') || null,
      metric,
      operator: form.get('operator'),
      severity: form.get('severity'),
      threshold: Number(form.get('threshold')),
      ...Object.fromEntries(numbers.map(([key]) => [key, Number(form.get(key))])),
      ...(rule ? { version: rule.version } : {}),
    });
  }
  return (
    <form
      className="my-4 grid gap-3 rounded-lg bg-slate-900 p-4 text-sm text-slate-300 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={submit}
    >
      <label>
        Rule name
        <input className={input} name="name" defaultValue={rule?.name} required maxLength={100} />
      </label>
      <label className="sm:col-span-2">
        Rule description
        <input
          className={input}
          name="description"
          defaultValue={rule?.description ?? ''}
          maxLength={500}
        />
      </label>
      <label>
        Metric
        <select
          className={input}
          value={metric}
          onChange={(e) => setMetric(e.target.value as Rule['metric'])}
        >
          {Object.entries(metrics).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Comparison
        <select className={input} name="operator" defaultValue={rule?.operator ?? 'GTE'}>
          {Object.entries(operators).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Threshold
        <input
          required
          className={input}
          name="threshold"
          type="number"
          step={metric.endsWith('COUNT') ? 1 : 'any'}
          min={0}
          max={metric === 'ERROR_RATE' ? 100 : metric.endsWith('COUNT') ? 1e9 : 86400000}
          defaultValue={rule?.threshold ?? 5}
        />
      </label>
      {numbers.map(([key, label, min, max, value]) => (
        <label key={key}>
          {label}
          <input
            required
            className={input}
            name={key}
            type="number"
            min={min}
            max={max}
            defaultValue={rule?.[key] ?? value}
          />
        </label>
      ))}
      <label>
        Severity
        <select className={input} name="severity" defaultValue={rule?.severity ?? 'WARNING'}>
          {['INFO', 'WARNING', 'CRITICAL'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-2">
        <button disabled={busy} className={button}>
          Save rule
        </button>
        <button type="button" className={button} onClick={cancel}>
          Cancel
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
      <p className="text-xs text-slate-400 sm:col-span-2">
        Each evaluation compares the selected metric over the trailing window. Too few requests
        produce insufficient data. Consecutive breaches trigger an alert.
      </p>
      {rule && <p>Saving starts a new evaluation sequence.</p>}
    </form>
  );
}

function History({
  path,
  ruleId,
  kind,
}: {
  path: string;
  ruleId: string;
  kind: 'events' | 'evaluations';
}) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['alerts', path, ruleId, kind, page],
    queryFn: () => getPage<Evaluation | AlertEvent>(path + '/' + ruleId + '/' + kind, page, 10),
    refetchInterval: 5000,
  });
  return (
    <section aria-label={kind} className="mt-3 text-xs text-slate-300">
      <h4 className="font-semibold capitalize">{kind}</h4>
      {query.isPending ? (
        'Loading…'
      ) : query.isError ? (
        <p role="alert">{extractApiErrorMessage(query.error)}</p>
      ) : (
        <>
          {!query.data.total && <p>No {kind} yet.</p>}
          {query.data.items.map((item) => {
            const e = 'evaluation' in item ? item.evaluation : item;
            return (
              <p key={item.id} className="border-b border-slate-800 py-2">
                {stamp(e.scheduledAt)} · <strong>{'type' in item ? item.type : e.outcome}</strong> ·{' '}
                {e.state} · v{e.version} · {condition(e)} · measured {e.value ?? '—'} ({e.samples}{' '}
                requests)
                {'timelineEntry' in item && item.timelineEntry && (
                  <Link
                    className="text-emerald-300"
                    to={path.split('/projects/')[0] + '/incidents/' + item.timelineEntry.incidentId}
                  >
                    {' '}
                    View incident{' '}
                  </Link>
                )}
                {'notificationSuppressed' in item && item.notificationSuppressed
                  ? ' · notification suppressed'
                  : ''}
              </p>
            );
          })}
          {query.data.total > 10 && (
            <div className="mt-2 flex gap-2">
              <button className={button} disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <button
                className={button}
                disabled={page * 10 >= query.data.total}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function AlertRules({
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
  const path = `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/alerts`;
  const cache = useQueryClient();
  const [editor, setEditor] = useState<Rule | null | undefined>();
  const [expanded, setExpanded] = useState('');
  const query = useQuery({
    queryKey: ['alerts', path],
    queryFn: () => getPage<Rule>(path, 1, 50),
    refetchInterval: 5000,
  });
  const change = useMutation({
    mutationFn: ({ id, body }: { id?: string; body?: Record<string, unknown> }) =>
      apiClient.request({
        method: !id ? 'post' : body ? 'patch' : 'delete',
        url: id ? path + '/' + id : path,
        data: body,
      }),
    onSuccess: () => {
      setEditor(undefined);
      void cache.invalidateQueries({ queryKey: ['alerts', path] });
    },
    onError: () => {
      void query.refetch();
    },
  });
  return (
    <section
      aria-label="Alert rules"
      className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 text-slate-100"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Alert rules</h2>
        <div className="flex gap-2">
          <button
            className={button}
            onClick={() => void cache.invalidateQueries({ queryKey: ['alerts', path] })}
          >
            Refresh alerts
          </button>
          {manage && (
            <button
              disabled={change.isPending}
              className={button}
              onClick={() => {
                change.reset();
                setEditor(null);
              }}
            >
              New rule
            </button>
          )}
        </div>
      </div>
      {manage && editor !== undefined && (
        <RuleEditor
          key={editor ? editor.id + ':' + editor.version : 'new'}
          rule={editor}
          busy={change.isPending}
          cancel={() => setEditor(undefined)}
          save={(body) => change.mutate({ id: editor?.id, body })}
        />
      )}
      {change.isError && (
        <p role="alert" className="text-rose-300">
          {extractApiErrorMessage(change.error)}
        </p>
      )}
      {query.isPending ? (
        <p>Loading alert rules…</p>
      ) : query.isError ? (
        <p role="alert">{extractApiErrorMessage(query.error)}</p>
      ) : !query.data.total ? (
        <p className="mt-3 text-sm text-slate-400">No rules for this environment.</p>
      ) : (
        query.data.items.map((r) => (
          <article
            key={r.id}
            className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-sm"
          >
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="font-semibold break-all">{r.name}</h3>
              <span
                className={
                  r.severity === 'CRITICAL'
                    ? 'text-rose-300'
                    : r.severity === 'WARNING'
                      ? 'text-amber-300'
                      : 'text-sky-300'
                }
              >
                {r.severity}
              </span>
              <strong
                className={
                  !r.enabled || r.state === 'INSUFFICIENT_DATA'
                    ? 'text-slate-400'
                    : r.active
                      ? 'text-rose-300'
                      : r.state === 'PENDING'
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                }
              >
                {r.enabled ? r.state : 'DISABLED'}
              </strong>
              {r.active && r.state === 'INSUFFICIENT_DATA' && <span>Breach still active</span>}
            </div>
            <p className="break-all text-slate-400">{r.description}</p>
            <p className="my-2">
              {condition(r)} · Current {r.lastValue ?? '—'} · {r.windowSeconds}s window, every{' '}
              {r.frequencySeconds}s
            </p>
            <p className="text-xs text-slate-400">
              Min {r.minSamples} requests · Fire after {r.breachCount} · Recover after{' '}
              {r.recoveryCount} · Cooldown {r.cooldownSeconds}s
            </p>
            <p className="text-xs text-slate-400">
              Last {stamp(r.lastEvaluatedAt)} · Next {stamp(r.nextEvaluationAt)}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className={button} onClick={() => setExpanded(expanded === r.id ? '' : r.id)}>
                History
              </button>
              {manage && (
                <>
                  <button
                    className={button}
                    disabled={change.isPending}
                    onClick={() => {
                      change.reset();
                      setEditor(r);
                    }}
                  >
                    Edit rule
                  </button>
                  <button
                    className={button}
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({ id: r.id, body: { enabled: !r.enabled, version: r.version } })
                    }
                  >
                    {r.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    className={button}
                    disabled={change.isPending}
                    onClick={() => {
                      if (window.confirm('Archive ' + r.name + '? Evaluation will stop.'))
                        change.mutate({ id: r.id });
                    }}
                  >
                    Archive rule
                  </button>
                </>
              )}
            </div>
            {expanded === r.id && (
              <>
                <History path={path} ruleId={r.id} kind="evaluations" />
                <History path={path} ruleId={r.id} kind="events" />
              </>
            )}
          </article>
        ))
      )}
    </section>
  );
}
