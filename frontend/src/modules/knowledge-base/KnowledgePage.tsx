import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { AppShell } from '../../components/layout/AppShell';
import { apiClient } from '../../lib/axios';
import { projectsApi } from '../projects/services/projectsApi';
import { workspacesApi } from '../workspaces/services/workspacesApi';
import { extractApiErrorMessage } from '../auth/services/authApi';

type DocumentRow = {
  id: string;
  title: string;
  category: string;
  bytes: number;
  filename: string;
  mime: string;
  projectId: string | null;
  environmentId: string | null;
  state: string;
  active: number | null;
  generation: number;
  updatedAt: string;
  uploader: { name: string };
  versions: { error: string | null; chunkCount: number; model: string; chunker: string }[];
};
type Listing = {
  items: DocumentRow[];
  total: number;
  chunks: number;
  groups: { state: string; _count: number; _sum: { bytes: number } }[];
};
type Chunk = {
  content: string;
  heading: string | null;
  page: number | null;
  id: string;
  sequence: number;
};
type Hit = Chunk & {
  score: number;
  documentId: string;
  title: string;
  version: number;
  citation: string;
};
const categories = [
  'RUNBOOK',
  'ARCHITECTURE',
  'INCIDENT_REPORT',
  'TROUBLESHOOTING',
  'API_DOCUMENTATION',
  'GENERAL',
];
const options = categories.map((c) => (
  <option value={c} key={c}>
    {c.replaceAll('_', ' ')}
  </option>
));
const panel = 'rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4';
const input =
  'min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100';
const button =
  'rounded-lg bg-cyan-300 px-4 py-2 text-sm text-slate-950 font-semibold hover:bg-cyan-200 disabled:opacity-50';
const link = 'text-cyan-300 hover:underline text-left';
const size = (n: number) => (n < 1024 ? n + ' B' : (n / 1024).toFixed(1) + ' KiB');
const pending = (doc?: DocumentRow) => doc && ['PROCESSING', 'QUEUED'].includes(doc.state);
const cite = (c: Chunk) =>
  [c.heading, c.page ? 'Page ' + c.page : null, 'Chunk ' + (c.sequence + 1)]
    .filter(Boolean)
    .join(' · ');
async function get<T>(path: string, params?: object): Promise<T> {
  return (await apiClient.get(path, { params })).data.data;
}

export function KnowledgePage() {
  const { workspaceId = '' } = useParams();
  return (
    <AppShell>
      <Library key={workspaceId} ws={workspaceId} />
    </AppShell>
  );
}
function Library({ ws }: { ws: string }) {
  const root = '/workspaces/' + ws + '/knowledge';
  const cache = useQueryClient();
  const [project, setProject] = useState('');
  const [environment, setEnvironment] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const paramsFromLink = new URLSearchParams(window.location.search);
  const fromLink = (key: string) => {
    const raw = paramsFromLink.get(key) ?? '';
    return /^[a-f0-9-]{36}$/.test(raw) ? raw : '';
  };
  const [selected, select] = useState(() => fromLink('document'));
  const [preview, setPreview] = useState(() =>
    Math.max(1, Math.min(26, Number.parseInt(paramsFromLink.get('page') ?? '1', 10) || 1)),
  );
  const [focus, setFocus] = useState(() => fromLink('chunk'));
  const [query, setQuery] = useState('');
  const [progress, setProgress] = useState(0);
  const params = { projectId: project || undefined, environmentId: environment || undefined };
  const workspace = useQuery({
    queryKey: ['workspace', ws],
    queryFn: () => workspacesApi.getOne(ws),
  });
  const manage = workspace.data?.permissions.includes('knowledge:manage');
  const projects = useQuery({ queryKey: ['projects', ws], queryFn: () => projectsApi.list(ws) });
  const chosen = projects.data?.find((p) => p.id === project);
  const scope = (d: DocumentRow) => {
    const p = projects.data?.find((p) => p.id === d.projectId);
    return d.projectId
      ? [p?.name, p?.environments.find((e) => e.id === d.environmentId)?.type]
          .filter(Boolean)
          .join(' / ')
      : 'Workspace';
  };
  const filters = { ...params, category: category || undefined };
  const listing = useQuery({
    queryKey: [root, 'list', filters, page],
    queryFn: () => get<Listing>(root, { ...filters, page }),
    refetchInterval: (q) =>
      q.state.data?.groups.some((g) => ['PROCESSING', 'QUEUED'].includes(g.state)) ? 1500 : 15000,
  });
  const detail = useQuery({
    queryKey: [root, selected],
    enabled: !!selected,
    queryFn: () => get<DocumentRow>(root + '/' + selected),
    refetchInterval: (q) => (pending(q.state.data) ? 1200 : false),
    retry: false,
  });
  const doc = detail.data;
  const chunks = useQuery({
    queryKey: [root, selected, doc?.active, preview],
    enabled: !!doc?.active,
    queryFn: () => get<Chunk[]>(root + '/' + selected + '/chunks', { page: preview }),
  });
  const search = useQuery({
    queryKey: [root, 'search', filters, query],
    enabled: !!query,
    retry: false,
    queryFn: async () =>
      (await apiClient.post(root + '/search', { ...filters, query })).data.data.results as Hit[],
  });
  function open(id: string, hit?: Hit) {
    select(id);
    setPreview(hit ? Math.floor(hit.sequence / 10) + 1 : 1);
    setFocus(hit?.id ?? '');
  }
  function reset() {
    setPage(1);
    open('');
    setQuery('');
  }
  const action = useMutation({
    mutationFn: async ({ kind, data }: { kind: string; data?: FormData }) => {
      const url = root + '/' + selected;
      if (kind === 'archive') await apiClient.delete(url);
      else if (kind === 'edit') await apiClient.patch(url, Object.fromEntries(data!));
      else if (kind === 'upload') {
        setProgress(0);
        const response = await apiClient.post(root, data, {
          headers: { 'Content-Type': 'multipart/form-data' },
          onUploadProgress: (e) => {
            if (e.total) setProgress(Math.floor((e.loaded * 100) / e.total));
          },
        });
        return response.data.data.id as string;
      } else await apiClient.post(url + '/' + kind);
    },
    onSuccess: async (id, { kind }) => {
      if (kind === 'archive') {
        open('');
        setQuery('');
      }
      if (id) {
        open(id);
        setPage(1);
      }
      await cache.invalidateQueries({ queryKey: [root] });
    },
  });
  const groups = listing.data?.groups ?? [];
  const count = (states?: string[]) =>
    groups.reduce((n, g) => n + (!states || states.includes(g.state) ? g._count : 0), 0);
  const stats = {
    Documents: count(),
    Ready: count(['READY']),
    Processing: count(['QUEUED', 'PROCESSING']),
    Failed: count(['FAILED']),
    'Indexed chunks': listing.data?.chunks ?? 0,
    Storage: size(groups.reduce((n, g) => n + g._sum.bytes, 0)),
  };
  const failure =
    action.error ||
    listing.error ||
    workspace.error ||
    projects.error ||
    detail.error ||
    chunks.error ||
    search.error;
  return (
    <main className="space-y-5 text-sm text-slate-300">
      <header>
        <p className="text-xs uppercase tracking-widest text-cyan-300">{workspace.data?.name}</p>
        <h1 className="my-2 text-2xl font-semibold text-white">Knowledge base</h1>
        <p>Search your team’s runbooks, incident reports and technical guides.</p>
      </header>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Object.entries(stats).map(([name, value]) => (
          <div className="rounded-xl border border-slate-800 p-4" key={name}>
            {name}
            <div className="mt-1 text-xl text-white">{listing.isPending ? '…' : value}</div>
          </div>
        ))}
      </div>
      <section className={panel}>
        <div className="flex flex-wrap gap-3">
          <select
            aria-label="Project scope"
            className={input}
            value={project}
            onChange={(e) => {
              setProject(e.target.value);
              setEnvironment('');
              reset();
            }}
          >
            <option value="">Workspace</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Environment scope"
            className={input}
            disabled={!project}
            value={environment}
            onChange={(e) => {
              setEnvironment(e.target.value);
              reset();
            }}
          >
            <option value="">No environment</option>
            {chosen?.environments.map((e) => (
              <option key={e.id} value={e.id}>
                {e.type}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter category"
            className={input}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              reset();
            }}
          >
            <option value="">All categories</option>
            {options}
          </select>
        </div>
        <p className="text-xs">
          Uploads use the selected scope. Search includes broader scopes. The list also includes
          nested scopes.
        </p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const q = String(new FormData(e.currentTarget).get('q')).trim();
            if (q === query && q) void search.refetch();
            setQuery(q);
          }}
        >
          <input
            className={input + ' flex-1'}
            name="q"
            required
            maxLength={500}
            aria-label="Search documents"
            placeholder="How do I restore a previous release?"
          />
          <button className={button}>Search</button>
        </form>
        {query && (
          <div className="space-y-3">
            <button className={link} onClick={() => setQuery('')}>
              Clear results
            </button>
            {search.isFetching && <p>Searching…</p>}
            {search.data?.length === 0 && <p>No relevant evidence found.</p>}
            {search.data?.map((h) => (
              <article key={h.id} className="space-y-2 border-t border-slate-800 pt-3">
                <button className={link} onClick={() => open(h.documentId, h)}>
                  {h.title} · v{h.version} · {cite(h)}
                </button>
                <p className="break-all text-xs">
                  Similarity {h.score.toFixed(3)} · {h.citation}
                </p>
                <p className="whitespace-pre-wrap break-words">{h.content}</p>
              </article>
            ))}
          </div>
        )}
      </section>
      {failure && (
        <p role="alert" className="text-rose-300">
          {extractApiErrorMessage(failure, 'Unable to complete this request')}
        </p>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <section className={panel}>
          <h2 className="text-lg text-white">Documents</h2>
          {listing.isLoading && <p>Loading documents…</p>}
          {listing.data?.items.length === 0 && <p>No documents in this view.</p>}
          {listing.data?.items.map((d) => (
            <article className="border-t border-slate-800 pt-4 space-y-1 break-words" key={d.id}>
              <div className="flex justify-between gap-2">
                <button className={link + ' font-semibold'} onClick={() => open(d.id)}>
                  {d.title}
                </button>
                <span className={d.state === 'FAILED' ? 'text-rose-300' : 'text-emerald-300'}>
                  {d.state}
                </span>
              </div>
              <p>
                {scope(d)} · {d.category} · {d.filename} · {size(d.bytes)} ·{' '}
                {d.versions[0].chunkCount} chunks
              </p>
              <p className="text-xs text-slate-400">
                {d.uploader.name} · {new Date(d.updatedAt).toLocaleString()}
              </p>
            </article>
          ))}
          <div className="flex justify-between">
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            Page {page}
            <button
              disabled={page * 12 >= (listing.data?.total ?? 0)}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        </section>
        <div className="min-w-0 space-y-4">
          {manage && (
            <form
              className={panel + ' flex flex-col'}
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                if (project) data.set('projectId', project);
                if (environment) data.set('environmentId', environment);
                action.mutate({ kind: 'upload', data });
              }}
            >
              <h2 className="text-lg text-white">Upload document</h2>
              <p className="text-xs text-slate-300">
                Text, Markdown or searchable PDF up to 2 MiB. Queued files wait for a worker. Search
                is available after indexing. Retry failed processing after checking the file and
                service.
              </p>
              <input
                className={input}
                aria-label="Document title"
                name="title"
                required
                maxLength={140}
                placeholder="Document title"
              />
              <select className={input} aria-label="Document category" name="category">
                {options}
              </select>
              <input
                aria-label="Document file"
                type="file"
                required
                name="file"
                accept=".pdf,.md,.txt"
              />
              <small>UTF-8 text, Markdown or text PDF · 2 MiB maximum</small>
              <button className={button} disabled={action.isPending}>
                {action.isPending && action.variables?.kind === 'upload'
                  ? 'Uploading ' + progress + '%'
                  : 'Upload'}
              </button>
            </form>
          )}
          {doc && (
            <section aria-label="Document details" className={panel + ' break-words'}>
              <button className={link} onClick={() => open('')}>
                Close details
              </button>
              <h2 className="text-xl text-white">{doc.title}</h2>
              <p>
                {doc.filename} · {doc.mime} · {scope(doc)}
              </p>
              <p aria-live="polite">
                Version {doc.generation} · {doc.state} · {doc.versions[0].chunkCount} chunks
              </p>
              {doc.active && doc.active !== doc.generation && (
                <p>Version {doc.active} remains searchable.</p>
              )}
              {doc.versions[0].error && <p className="text-rose-300">{doc.versions[0].error}</p>}
              {manage && (
                <>
                  <form
                    className="flex flex-col gap-2"
                    key={doc.id}
                    onSubmit={(e) => {
                      e.preventDefault();
                      action.mutate({ kind: 'edit', data: new FormData(e.currentTarget) });
                    }}
                  >
                    <input
                      className={input}
                      name="title"
                      aria-label="Edit title"
                      required
                      maxLength={140}
                      defaultValue={doc.title}
                    />
                    <select
                      className={input}
                      name="category"
                      aria-label="Edit category"
                      defaultValue={doc.category}
                    >
                      {options}
                    </select>
                    <button className={link}>Save metadata</button>
                  </form>
                  <div className="flex gap-4">
                    {['FAILED', 'READY'].includes(doc.state) && (
                      <button
                        className={link}
                        disabled={action.isPending}
                        onClick={() =>
                          action.mutate({ kind: doc.state === 'FAILED' ? 'retry' : 'reindex' })
                        }
                      >
                        {doc.state === 'FAILED' ? 'Retry' : 'Reindex'}
                      </button>
                    )}
                    <button
                      className="text-rose-300"
                      disabled={action.isPending}
                      onClick={() => {
                        if (confirm('Archive this document and remove its file and vectors?'))
                          action.mutate({ kind: 'archive' });
                      }}
                    >
                      Archive
                    </button>
                  </div>
                </>
              )}
              {chunks.data?.map((c) => (
                <div
                  key={c.id}
                  className={
                    focus === c.id
                      ? 'rounded-lg border border-cyan-500 p-3'
                      : 'border-t border-slate-700 pt-3'
                  }
                >
                  <strong>{cite(c)}</strong>
                  <pre className="whitespace-pre-wrap break-words mt-2">{c.content}</pre>
                </div>
              ))}
              {doc.active && (
                <div className="flex justify-between">
                  <button disabled={preview === 1} onClick={() => setPreview(preview - 1)}>
                    Earlier chunks
                  </button>
                  <button
                    disabled={chunks.data?.length !== 10}
                    onClick={() => setPreview(preview + 1)}
                  >
                    More chunks
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
