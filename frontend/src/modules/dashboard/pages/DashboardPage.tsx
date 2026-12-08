import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../../lib/axios';
import { useAuth } from '../../auth/context/AuthContext';
import { authApi } from '../../auth/services/authApi';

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

export function DashboardPage() {
  const { user, logout, logoutAll } = useAuth();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const profileQuery = useQuery({
    queryKey: ['auth-me', user?.id],
    queryFn: authApi.getMe,
    enabled: Boolean(user),
  });

  const healthQuery = useQuery({
    queryKey: ['backend-health'],
    queryFn: async () => {
      const response = await apiClient.get<HealthResponse>('/health');
      return response.data.data;
    },
  });

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
  }

  async function handleLogoutAll() {
    setIsLoggingOut(true);
    try {
      await logoutAll();
      navigate('/login', { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
  }

  const activeUser = profileQuery.data ?? user;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
              PulseOps
            </span>
            <span className="text-sm text-slate-400">Developer Console</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void profileQuery.refetch()}
              disabled={profileQuery.isFetching}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-60"
            >
              {profileQuery.isFetching ? 'Refreshing...' : 'Verify session'}
            </button>
            <button
              type="button"
              onClick={() => void handleLogoutAll()}
              disabled={isLoggingOut}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-60"
            >
              Log out all devices
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={isLoggingOut}
              className="rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-300 ring-1 ring-rose-500/30 transition hover:bg-rose-500/25 disabled:opacity-60"
            >
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
          <h1 className="text-xl font-semibold text-white">
            Welcome, {activeUser?.name ?? 'Developer'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Authenticated via memory-held JWT access token and HttpOnly refresh cookie.
          </p>

          <dl className="mt-5 grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-slate-950 p-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">Email</dt>
              <dd className="mt-0.5 font-medium text-slate-200">{activeUser?.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">User ID</dt>
              <dd className="mt-0.5 truncate font-mono text-xs text-slate-300">{activeUser?.id}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Session Verification</dt>
              <dd className="mt-0.5 text-emerald-400">
                {profileQuery.isError ? 'Failed' : 'Active'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-sm font-medium text-slate-300">Backend Health</h2>
          {healthQuery.isLoading && (
            <p className="mt-2 text-xs text-slate-400">Checking /api/v1/health...</p>
          )}
          {healthQuery.isError && (
            <p className="mt-2 text-xs text-amber-400">Backend unreachable.</p>
          )}
          {healthQuery.data && (
            <dl className="mt-3 grid grid-cols-2 gap-4 rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Service</dt>
                <dd className="mt-0.5 text-slate-200">{healthQuery.data.service}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Database</dt>
                <dd className="mt-0.5 capitalize text-emerald-400">{healthQuery.data.database}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Environment</dt>
                <dd className="mt-0.5 text-slate-200">{healthQuery.data.environment}</dd>
              </div>
            </dl>
          )}
        </section>
      </main>
    </div>
  );
}
