import { useQuery } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router-dom';
import { apiClient } from '../lib/axios';

interface HealthResponse {
  success: boolean;
  data: {
    status: string;
    service: string;
    environment: string;
    database: string;
    timestamp: string;
  };
}

function HomePage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['backend-health'],
    queryFn: async () => {
      const response = await apiClient.get<HealthResponse>('/health');
      return response.data.data;
    },
  });

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-12">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 shadow-lg">
        <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
          PulseOps Platform
        </span>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white">
          API Monitoring &amp; Incident Management
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Monorepo foundation initialized. Feature modules will be connected incrementally.
        </p>

        <div className="mt-6 rounded-lg border border-slate-800 bg-slate-950 p-4 text-sm">
          <p className="font-medium text-slate-300">Backend Connection Status</p>
          {isLoading && <p className="mt-1 text-slate-400">Checking /api/v1/health...</p>}
          {isError && (
            <p className="mt-1 text-amber-400">
              Backend unreachable. Start the backend server to verify live connectivity.
            </p>
          )}
          {data && (
            <dl className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-300">
              <div>
                <dt className="text-slate-500">Service</dt>
                <dd>{data.service}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Database</dt>
                <dd className="capitalize">{data.database}</dd>
              </div>
            </dl>
          )}
        </div>
      </div>
    </main>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
