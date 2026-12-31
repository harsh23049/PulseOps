import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Legend,
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { extractApiErrorMessage } from '../../auth/services/authApi';
import type { ProjectEnvironment } from '../../projects/types/project.types';
import { monitoringApi } from '../services/monitoringApi';
import type { MonitoringRange } from '../types/monitoring.types';

interface ProjectMonitoringSectionProps {
  workspaceId: string;
  projectId: string;
  environments: ProjectEnvironment[];
  selectedEnvId: string;
  onSelectEnvId: (envId: string) => void;
}

const interval = Number(import.meta.env.VITE_MONITORING_REFRESH_MS ?? 30000);
const polling = {
  refetchInterval:
    interval === 0
      ? (false as const)
      : Number.isFinite(interval)
        ? Math.min(3600000, Math.max(1000, interval))
        : 30000,
  refetchIntervalInBackground: false,
};
const RANGE_OPTIONS: Array<{ value: MonitoringRange; label: string }> = [
  { value: '1h', label: 'Last 1h' },
  { value: '24h', label: 'Last 24h' },
  { value: '7d', label: 'Last 7d' },
  { value: '30d', label: 'Last 30d' },
];

function formatLatency(value: number | null): string {
  if (value === null) return '—';
  return `${value.toFixed(1)} ms`;
}

function formatBucketLabel(iso: string, range: MonitoringRange): string {
  const date = new Date(iso);
  if (range === '1h' || range === '24h') {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function ProjectMonitoringSection({
  workspaceId,
  projectId,
  environments,
  selectedEnvId,
  onSelectEnvId,
}: ProjectMonitoringSectionProps) {
  const [range, setRange] = useState<MonitoringRange>('24h');
  const [endpointsPage, setEndpointsPage] = useState(1);
  const [errorsPage, setErrorsPage] = useState(1);

  const enabled = Boolean(workspaceId && projectId && selectedEnvId);

  const overviewQuery = useQuery({
    queryKey: ['monitoring-overview', workspaceId, projectId, selectedEnvId, range],
    queryFn: () =>
      monitoringApi.getOverview({
        workspaceId,
        projectId,
        environmentId: selectedEnvId,
        range,
      }),
    enabled,
    ...polling,
    retry: false,
  });

  const endpointsQuery = useQuery({
    queryKey: ['monitoring-endpoints', workspaceId, projectId, selectedEnvId, range, endpointsPage],
    queryFn: () =>
      monitoringApi.getEndpoints({
        workspaceId,
        projectId,
        environmentId: selectedEnvId,
        range,
        page: endpointsPage,
        limit: 10,
      }),
    enabled,
    ...polling,
  });

  const errorsQuery = useQuery({
    queryKey: ['monitoring-errors', workspaceId, projectId, selectedEnvId, range, errorsPage],
    queryFn: () =>
      monitoringApi.getRecentErrors({
        workspaceId,
        projectId,
        environmentId: selectedEnvId,
        range,
        page: errorsPage,
        limit: 10,
      }),
    enabled,
    ...polling,
  });

  const handleRangeChange = (nextRange: MonitoringRange) => {
    setRange(nextRange);
    setEndpointsPage(1);
    setErrorsPage(1);
  };

  const handleEnvChange = (envId: string) => {
    onSelectEnvId(envId);
    setEndpointsPage(1);
    setErrorsPage(1);
  };

  const handleRefresh = () => {
    void overviewQuery.refetch();
    void endpointsQuery.refetch();
    void errorsQuery.refetch();
  };

  const summary = overviewQuery.data?.summary;
  const chartData = (overviewQuery.data?.timeSeries ?? []).map((bucket) => ({
    ...bucket,
    label: formatBucketLabel(bucket.timestamp, range),
  }));

  return (
    <section
      aria-label="API Monitoring"
      className="rounded-xl border border-slate-800 bg-slate-900/70 p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white">API Monitoring &amp; Telemetry</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Completed requests from your Express SDK. Error rate counts HTTP 5xx responses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Monitoring environment"
            value={selectedEnvId}
            onChange={(e) => handleEnvChange(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-200"
          >
            {environments.map((envItem) => (
              <option key={envItem.id} value={envItem.id}>
                {envItem.type}
              </option>
            ))}
          </select>

          <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleRangeChange(opt.value)}
                className={`rounded-md px-2.5 py-1 text-xs transition ${
                  range === opt.value
                    ? 'bg-emerald-500/20 font-medium text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={overviewQuery.isFetching}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            {overviewQuery.isFetching ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {overviewQuery.isLoading ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-lg border border-slate-800 bg-slate-950/80"
            />
          ))}
        </div>
      ) : overviewQuery.isError ? (
        <div className="mt-6 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          <p>{extractApiErrorMessage(overviewQuery.error, 'Failed to load monitoring metrics.')}</p>
          <button
            type="button"
            onClick={handleRefresh}
            className="mt-3 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/30"
          >
            Retry
          </button>
        </div>
      ) : summary && summary.totalRequests === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-slate-700 bg-slate-950/70 p-6">
          <h3 className="text-sm font-semibold text-white">No telemetry received yet</h3>
          <p className="mt-1 text-xs text-slate-400">
            Install and configure <code className="text-emerald-300">pulseops-node</code> with an
            API key for this environment to start collecting request volume, error rates, and
            latency percentiles.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 p-3 font-mono text-xs text-slate-300">
            {`const { PulseOps } = require('pulseops-node');
const pulseops = new PulseOps({
  apiKey: process.env.PULSEOPS_API_KEY,
  endpoint: '${new URL(import.meta.env.VITE_API_URL || '/api/v1', window.location.origin).origin}',
  serviceName: 'my-express-api',
});
app.use(pulseops.middleware());`}
          </pre>
        </div>
      ) : summary ? (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <p className="text-xs text-slate-400">Total Requests</p>
              <p className="mt-1 text-2xl font-semibold text-white">
                {summary.totalRequests.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {summary.successfulRequests.toLocaleString()} non-5xx
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <p className="text-xs text-slate-400">Error Rate (5xx)</p>
              <p
                className={`mt-1 text-2xl font-semibold ${
                  summary.errorRate > 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {summary.errorRate.toFixed(2)}%
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {summary.failedRequests.toLocaleString()} failed requests
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <p className="text-xs text-slate-400">Avg / p50 Latency</p>
              <p className="mt-1 text-2xl font-semibold text-white">
                {formatLatency(summary.avgLatencyMs)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                p50: {formatLatency(summary.p50LatencyMs)}
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <p className="text-xs text-slate-400">p95 / p99 Latency</p>
              <p className="mt-1 text-2xl font-semibold text-white">
                {formatLatency(summary.p95LatencyMs)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                p99: {formatLatency(summary.p99LatencyMs)}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Request &amp; Error Volume
            </h3>
            <div aria-label="Requests and HTTP 5xx errors over time" className="mt-3 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <Legend />
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#020617',
                      borderColor: '#334155',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="totalRequests"
                    name="Requests"
                    stroke="#10b981"
                    fill="#10b981"
                    fillOpacity={0.18}
                  />
                  <Area
                    type="monotone"
                    dataKey="failedRequests"
                    name="5xx Errors"
                    stroke="#f43f5e"
                    fill="#f43f5e"
                    fillOpacity={0.25}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Endpoint Performance
              </h3>
              {endpointsQuery.isLoading ? (
                <p className="mt-3 text-xs text-slate-400">Loading endpoints...</p>
              ) : endpointsQuery.data && endpointsQuery.data.items.length > 0 ? (
                <>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-3">Endpoint</th>
                          <th className="py-2 pr-3 text-right">Reqs</th>
                          <th className="py-2 pr-3 text-right">Err %</th>
                          <th className="py-2 pr-3 text-right">Avg</th>
                          <th className="py-2 text-right">p95</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 text-slate-200">
                        {endpointsQuery.data.items.map((ep) => (
                          <tr key={`${ep.method}:${ep.route}`}>
                            <td className="py-2 pr-3 font-mono">
                              <span className="mr-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                {ep.method}
                              </span>
                              {ep.route}
                            </td>
                            <td className="py-2 pr-3 text-right">{ep.totalRequests}</td>
                            <td
                              className={`py-2 pr-3 text-right ${
                                ep.errorRate > 0 ? 'text-rose-400' : 'text-slate-300'
                              }`}
                            >
                              {ep.errorRate.toFixed(1)}%
                            </td>
                            <td className="py-2 pr-3 text-right">{ep.avgLatencyMs.toFixed(1)}ms</td>
                            <td className="py-2 text-right">{ep.p95LatencyMs.toFixed(1)}ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {endpointsQuery.data.total > 10 && (
                    <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                      <button
                        type="button"
                        disabled={endpointsPage <= 1}
                        onClick={() => setEndpointsPage((p) => Math.max(1, p - 1))}
                        className="rounded border border-slate-700 px-2 py-1 disabled:opacity-40"
                      >
                        Prev
                      </button>
                      <span>Page {endpointsPage}</span>
                      <button
                        type="button"
                        disabled={endpointsPage * 10 >= endpointsQuery.data.total}
                        onClick={() => setEndpointsPage((p) => p + 1)}
                        className="rounded border border-slate-700 px-2 py-1 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-3 text-xs text-slate-500">No endpoint data in this range.</p>
              )}
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Recent Errors (5xx)
              </h3>
              {errorsQuery.isLoading ? (
                <p className="mt-3 text-xs text-slate-400">Loading recent errors...</p>
              ) : errorsQuery.data && errorsQuery.data.items.length > 0 ? (
                <>
                  <ul className="mt-3 divide-y divide-slate-800/80">
                    {errorsQuery.data.items.map((errItem) => (
                      <li key={errItem.id} className="py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-slate-200">
                            <span className="mr-1.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                              {errItem.statusCode}
                            </span>
                            {errItem.method} {errItem.route}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {new Date(errItem.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        {(errItem.errorName || errItem.errorCode || errItem.errorMessage) && (
                          <p className="mt-1 truncate text-[11px] text-rose-300/90">
                            {[errItem.errorName, errItem.errorCode, errItem.errorMessage]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                  {errorsQuery.data.total > 10 && (
                    <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                      <button
                        type="button"
                        disabled={errorsPage <= 1}
                        onClick={() => setErrorsPage((p) => Math.max(1, p - 1))}
                        className="rounded border border-slate-700 px-2 py-1 disabled:opacity-40"
                      >
                        Prev
                      </button>
                      <span>Page {errorsPage}</span>
                      <button
                        type="button"
                        disabled={errorsPage * 10 >= errorsQuery.data.total}
                        onClick={() => setErrorsPage((p) => p + 1)}
                        className="rounded border border-slate-700 px-2 py-1 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-3 text-xs text-slate-500">No 5xx errors in this range.</p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
