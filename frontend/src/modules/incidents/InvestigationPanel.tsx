import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../lib/axios';
import { extractApiErrorMessage } from '../auth/services/authApi';
type Run = {
  id: string;
  automatic: boolean;
  requester?: { name: string };
  status: string;
  createdAt: string;
  completedAt?: string;
  model: string;
  durationMs?: number;
  tokens?: number;
  failure?: string;
};
type Config = {
  dailyLimit: number;
  intervalMinutes: number;
  severities: string[];
  review: boolean;
};
type Report = {
  summary: string[];
  impact: string[];
  observations: string[];
  documentation: string[];
  hypotheses: {
    title: string;
    explanation: string;
    confidence: string;
    support: string[];
    contrary: string[];
    missing: string;
    verify: string;
  }[];
  recommendations: {
    action: string;
    rationale: string;
    priority: string;
    risk: string;
    benefit: string;
    support: string[];
  }[];
  missing: string;
  limitations: string;
};
type Detail = Run & {
  result: Report | null;
  evidence: {
    label: string;
    kind: string;
    content: Record<string, unknown>;
    reference: string;
    unavailable: boolean;
    collectedAt: string;
  }[];
  feedback: {
    id: string;
    author?: { name: string };
    action: string;
    notes?: string;
    hypothesis: number | null;
    createdAt: string;
  }[];
  executions: { tools?: { limited: boolean; retrieval: string } }[];
};
const button =
  'rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-emerald-200 hover:bg-slate-800 disabled:opacity-50';
const get = async <T,>(url: string): Promise<T> => (await apiClient.get(url)).data.data;
export function InvestigationPanel({ path, manage }: { path: string; manage: boolean }) {
  const base = path + '/investigations';
  const cache = useQueryClient();
  const [selected, select] = useState('');
  const [page, setPage] = useState(1);
  const [notes, setNotes] = useState('');
  const settings = useQuery({
    queryKey: ['ai', base, 'settings'],
    queryFn: () => get<{ enabled: boolean; config: Config }>(base + '/settings'),
    retry: false,
    refetchInterval: 60000,
  });
  const history = useQuery({
    queryKey: ['ai', base, 'history', page],
    queryFn: () => get<Run[]>(base + '?page=' + page),
    refetchInterval: (q) => (q.state.data?.some((r) => !r.completedAt) ? 1200 : 15000),
  });
  const run = history.data?.find((r) => r.id === selected) ?? history.data?.[0];
  const url = base + '/' + run?.id;
  const current = useQuery({
    queryKey: ['ai', base, run?.id, run?.status],
    queryFn: () => get<Detail>(url),
    enabled: !!run,
  });
  const write = useMutation({
    mutationFn: ({ target, data }: { target: string; data: object }) =>
      target.endsWith('/settings') ? apiClient.put(target, data) : apiClient.post(target, data),
    onSuccess: (_, v) => {
      if (v.target === base || v.target.endsWith('/retry')) {
        select('');
        setPage(1);
      }
      setNotes('');
      return cache.invalidateQueries({ queryKey: ['ai', base] });
    },
  });
  const send = (target: string, data: object = {}) => write.mutate({ target, data });
  const feedback = (action: string, hypothesis?: number) =>
    send(url + '/feedback', { action, hypothesis, notes: notes.trim() || undefined });
  const info = current.data,
    r = info?.result,
    c = settings.data?.config;
  function describe(label: string) {
    const e = info?.evidence.find((x) => x.label === label);
    if (!e) return '';
    const v = e.content;
    switch (e.kind) {
      case 'INCIDENT':
        return [
          v.severity,
          v.status,
          v.title,
          v.active ? 'active condition' : 'condition cleared',
        ].join(' · ');
      case 'ALERT_EVALUATION':
        return (
          String(v.metric) +
          ' observed ' +
          v.value +
          ' against ' +
          v.operator +
          ' ' +
          v.threshold +
          ' over ' +
          v.samples +
          ' samples'
        );
      case 'HEALTH_CHECK_RESULT':
        return 'Expected HTTP ' + v.expectedStatus + ', observed ' + (v.status ?? v.failure);
      case 'TELEMETRY_AGGREGATE':
        return (
          e.reference +
          ' detection · ' +
          v.requests +
          ' requests · ' +
          v.errors +
          ' HTTP errors · p95 ' +
          (v.p95 == null ? 'unavailable' : Number(v.p95).toFixed(1) + ' ms') +
          (v.capped ? ' (sample capped)' : '')
        );
      case 'KNOWLEDGE_CHUNK':
        return (
          'v' +
          v.version +
          ' · ' +
          (v.section || v.topics || 'Document section') +
          (v.page ? ' · page ' + v.page : '')
        );
      default:
        return 'Prior incident · ' + v.status + ' · ' + v.at;
    }
  }
  function cite(labels: string[]) {
    return labels.map((l) => (
      <a key={l} className="ml-2 text-emerald-300 underline" href={'#evidence-' + l}>
        {l} · {describe(l)}
      </a>
    ));
  }
  const fail = history.error || settings.error || current.error;
  return (
    <section
      aria-label="AI investigation"
      className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5 text-sm"
    >
      <h2 className="text-lg font-semibold">AI investigation</h2>
      {fail ? (
        <p role="alert">{extractApiErrorMessage(fail)}</p>
      ) : settings.isLoading || history.isLoading ? (
        <p>Loading investigations…</p>
      ) : (
        <>
          {!settings.data?.enabled ? (
            <p>AI configuration required or provider unavailable. Monitoring stays active.</p>
          ) : manage ? (
            <button
              className={button}
              disabled={write.isPending || history.data?.some((x) => !x.completedAt)}
              onClick={() => send(base)}
            >
              Run AI Investigation
            </button>
          ) : (
            <p>Only owners and admins can request investigations.</p>
          )}
          {manage && c && (
            <details>
              <summary>Workspace investigation settings</summary>
              <form
                className="flex flex-wrap items-center gap-4 py-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  send(base + '/settings', {
                    dailyLimit: Number(data.get('limit')),
                    intervalMinutes: Number(data.get('interval')),
                    severities: data.getAll('severity'),
                    review: data.has('review'),
                  });
                }}
              >
                <span>Automatic runs</span>
                {['CRITICAL', 'WARNING', 'INFO'].map((s) => (
                  <label key={s}>
                    <input
                      type="checkbox"
                      name="severity"
                      value={s}
                      defaultChecked={c.severities.includes(s)}
                    />{' '}
                    {s}
                  </label>
                ))}
                <label>
                  Daily limit{' '}
                  <input
                    name="limit"
                    className="w-16"
                    type="number"
                    defaultValue={c.dailyLimit}
                    min={1}
                    max={50}
                  />
                </label>
                <label>
                  Minutes between automatic runs{' '}
                  <input
                    name="interval"
                    type="number"
                    defaultValue={c.intervalMinutes}
                    min={15}
                    max={1440}
                  />
                </label>
                <label>
                  <input type="checkbox" name="review" defaultChecked={c.review} /> Request human
                  review
                </label>
                <button className={button}>Save settings</button>
              </form>
            </details>
          )}
          {write.error && <p role="alert">{extractApiErrorMessage(write.error)}</p>}
          <h3>Investigation history</h3>
          {!run && <p>No investigations yet.</p>}
          {history.data?.map((x) => (
            <button
              key={x.id}
              aria-pressed={x.id === run?.id}
              className={button + ' block aria-pressed:border-emerald-400'}
              onClick={() => {
                select(x.id);
                setNotes('');
              }}
            >
              {new Date(x.createdAt).toLocaleString()} ·{' '}
              {x.automatic ? 'Automatic' : (x.requester?.name ?? 'Former member')} · {x.model} ·{' '}
              {x.status} {x.durationMs != null && '· ' + x.durationMs + ' ms'}{' '}
              {x.tokens != null && '· ' + x.tokens + ' tokens'}
            </button>
          ))}
          {page > 1 && (
            <button className={button} onClick={() => setPage(page - 1)}>
              Newer
            </button>
          )}
          {history.data?.length === 20 && (
            <button className={button} onClick={() => setPage(page + 1)}>
              Older
            </button>
          )}
          {run && !run.completedAt && manage && (
            <button className={button} onClick={() => send(url + '/cancel')}>
              Cancel investigation
            </button>
          )}
          {run?.status === 'FAILED' && (
            <p>
              {run.failure}{' '}
              {manage && settings.data?.enabled && (
                <button className={button} onClick={() => send(url + '/retry')}>
                  Retry investigation
                </button>
              )}
            </p>
          )}
          {info && r && (
            <>
              <h3 className="font-semibold text-emerald-200">
                Advisory report · human approval required
              </h3>
              <p>Incident summary {cite(r.summary)}</p>
              <p>Observed impact {cite(r.impact)}</p>
              <p>Observed facts {cite(r.observations)}</p>
              <p>
                Relevant documentation{' '}
                {r.documentation.length ? cite(r.documentation) : 'No matching sources'}
              </p>
              <h3>Possible causes · qualitative confidence</h3>
              {!r.hypotheses.length && <p>Inconclusive evidence</p>}
              {r.hypotheses.map((h, j) => (
                <article key={j} className="space-y-2 rounded bg-slate-950 p-4">
                  <strong>
                    {j + 1}. {h.title} · {h.confidence}
                  </strong>
                  <p>
                    {h.explanation} {cite(h.support)}
                  </p>
                  <p>Contrary evidence {h.contrary.length ? cite(h.contrary) : 'None cited'}</p>
                  <p>Missing · {h.missing}</p>
                  <p>Verify · {h.verify}</p>
                  {manage &&
                    ['ACCEPT', 'REJECT', 'CONFIRM'].map((a) => (
                      <button className={button} key={a} onClick={() => feedback(a, j)}>
                        {a === 'CONFIRM' ? 'Mark human-confirmed' : a}
                      </button>
                    ))}
                </article>
              ))}
              {r.recommendations.map((a, j) => (
                <article key={j}>
                  <strong>
                    Suggested action · {a.priority} · {a.action}
                  </strong>
                  <p>
                    {a.rationale} {cite(a.support)}
                  </p>
                  <p>Benefit · {a.benefit}</p>
                  <p>Risk · {a.risk}</p>
                </article>
              ))}
              <p>Missing evidence · {r.missing}</p>
              <p>Limitations · {r.limitations}</p>
              {info.executions.map(
                (e, j) =>
                  e.tools && (
                    <p key={j}>
                      Retrieval {e.tools.retrieval} {e.tools.limited && '· Evidence truncated'}
                    </p>
                  ),
              )}
              <h3>Human review</h3>
              <textarea
                aria-label="Review notes"
                maxLength={1000}
                className="w-full rounded bg-slate-950 p-3"
                placeholder="Review notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <button className={button} onClick={() => feedback('HELPFUL')}>
                Helpful
              </button>
              <button className={button} onClick={() => feedback('UNHELPFUL')}>
                Not helpful
              </button>
              <button disabled={!notes.trim()} className={button} onClick={() => feedback('NOTE')}>
                Add review note
              </button>
              {info.feedback.map((f) => (
                <p key={f.id}>
                  {f.author?.name ?? 'Former member'} · {new Date(f.createdAt).toLocaleString()} ·{' '}
                  {f.action === 'CONFIRM' ? 'Human-confirmed' : f.action}{' '}
                  {f.hypothesis != null && 'hypothesis ' + (f.hypothesis + 1)} {f.notes}
                </p>
              ))}
            </>
          )}
          {info?.evidence.map((e) => (
            <article
              className="scroll-mt-24 break-words rounded bg-slate-950 p-3 target:ring-2 target:ring-emerald-300"
              key={e.label}
              id={'evidence-' + e.label}
            >
              <strong>
                {e.label} · {e.kind}
              </strong>{' '}
              · {new Date(e.collectedAt).toLocaleString()}
              <p>
                {e.kind === 'KNOWLEDGE_CHUNK' && !e.unavailable && (
                  <a
                    className="mr-3 text-emerald-300 underline"
                    href={
                      path.split('/incidents')[0] +
                      '/knowledge?document=' +
                      e.content.documentId +
                      '&chunk=' +
                      e.reference.split(':')[3] +
                      '&page=' +
                      (Math.floor(Number(e.content.sequence) / 10) + 1)
                    }
                  >
                    Open section
                  </a>
                )}
                {e.kind === 'HISTORICAL_INCIDENT' && (
                  <a
                    className="mr-3 text-emerald-300 underline"
                    href={path.split('/incidents/')[0] + '/incidents/' + e.reference}
                  >
                    Open incident
                  </a>
                )}
                {e.reference} {e.unavailable && '· Original section unavailable'}
              </p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4">
                {Object.entries(e.content).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-slate-400">{k}</dt>
                    <dd className="min-w-0 break-all">
                      {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
