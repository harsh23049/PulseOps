import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../modules/auth/context/AuthContext';
import { NotificationBell } from '../../modules/notifications/components/NotificationBell';
import { useNotificationSocket } from '../../modules/notifications/hooks/useNotificationSocket';
import { workspacesApi } from '../../modules/workspaces/services/workspacesApi';

interface AppShellProps {
  children: ReactNode;
  onVerifySession?: () => void;
  isVerifyingSession?: boolean;
}

export function AppShell({ children, onVerifySession, isVerifyingSession }: AppShellProps) {
  const { workspaceId } = useParams<{ workspaceId?: string }>();
  const { logout, logoutAll } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useNotificationSocket();

  const workspacesQuery = useQuery({
    queryKey: ['workspaces'],
    queryFn: workspacesApi.listMy,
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

  function handleWorkspaceSwitch(nextId: string) {
    if (!nextId) {
      navigate('/dashboard');
      return;
    }
    navigate(`/workspaces/${nextId}/projects`);
  }

  const workspaces = workspacesQuery.data ?? [];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/dashboard" className="flex items-center gap-2.5">
              <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
                PulseOps
              </span>
            </Link>

            <select
              aria-label="Workspace switcher"
              value={workspaceId ?? ''}
              onChange={(e) => handleWorkspaceSwitch(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All Workspaces</option>
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.currentUserRole})
                </option>
              ))}
            </select>

            {workspaceId && (
              <nav className="flex items-center gap-1 text-xs font-medium">
                <Link
                  to={`/workspaces/${workspaceId}/projects`}
                  className={`rounded-md px-2.5 py-1.5 transition ${
                    location.pathname.includes('/projects')
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Projects
                </Link>
                <Link
                  to={`/workspaces/${workspaceId}/incidents`}
                  className={`rounded-md px-2.5 py-1.5 ${location.pathname.includes('/incidents') ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  Incidents
                </Link>
                <Link
                  to={`/workspaces/${workspaceId}/knowledge`}
                  className={`rounded-md px-2.5 py-1.5 ${location.pathname.includes('/knowledge') ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  Knowledge base
                </Link>
                <Link
                  to={`/workspaces/${workspaceId}/members`}
                  className={`rounded-md px-2.5 py-1.5 transition ${
                    location.pathname.includes('/members')
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Members
                </Link>
                <Link
                  to={`/workspaces/${workspaceId}/settings`}
                  className={`rounded-md px-2.5 py-1.5 transition ${
                    location.pathname.includes('/settings')
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Settings
                </Link>
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <NotificationBell />
            {onVerifySession && (
              <button
                type="button"
                onClick={onVerifySession}
                disabled={isVerifyingSession}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-60"
              >
                {isVerifyingSession ? 'Refreshing...' : 'Verify session'}
              </button>
            )}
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

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">{children}</main>
    </div>
  );
}
