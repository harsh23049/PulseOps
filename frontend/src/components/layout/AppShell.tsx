import {
  Activity,
  LayoutDashboard,
  Folders,
  ChartLine,
  BellRing,
  Layers,
  HeartPulse,
  BookOpen,
  ScanSearch,
  Users,
  Settings,
  Menu,
  UserRound,
} from 'lucide-react';
import { projectsApi } from '../../modules/projects/services/projectsApi';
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
  const { workspaceId, projectId } = useParams();
  const [open, toggle] = useState(false);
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

  const current = workspaces.find((w) => w.id === workspaceId);
  const projects = useQuery({
    queryKey: ['projects', workspaceId],
    queryFn: () => projectsApi.list(workspaceId!),
    enabled: !!current,
  });
  const base = '/workspaces/' + workspaceId;
  const project = projectId ?? projects.data?.[0]?.id;
  const target = base + '/projects' + (project ? '/' + project : '');
  const links = [
    ['Overview', base + '/overview', LayoutDashboard],
    ['Projects', base + '/projects', Folders],
    ['Monitoring', target + '#monitoring', ChartLine],
    ['Alerts', target + '#alerts', BellRing],
    ['Incidents', base + '/incidents', Layers],
    ['Uptime', target + '#uptime', HeartPulse],
    ['Knowledge base', base + '/knowledge', BookOpen],
    ['AI investigations', base + '/overview#investigations', ScanSearch],
    ['Members', base + '/members', Users],
    ['Settings', base + '/settings', Settings],
  ] as const;
  const nav = (
    <nav aria-label="Workspace" className="space-y-1 p-3">
      <p className="px-3 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
        Workspace
      </p>
      {links.map(([name, to, Icon]) => {
        const active =
          location.pathname + location.hash === to ||
          (name === 'Incidents' && location.pathname.startsWith(to + '/')) ||
          (name === 'Projects' && projectId && !location.hash);
        return (
          <Link
            key={name}
            onClick={() => toggle(false)}
            className={
              'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm ' +
              (active ? 'bg-emerald-400/10 text-emerald-300' : 'text-slate-300 hover:bg-slate-800')
            }
            aria-current={active ? 'page' : undefined}
            to={to}
          >
            <Icon size={17} />
            {name}
          </Link>
        );
      })}
    </nav>
  );
  return (
    <div
      className="min-h-screen"
      onKeyDown={(e) => {
        if (e.key === 'Escape') toggle(false);
      }}
    >
      <a href="#content" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-slate-900 px-4 py-3">
        {current && (
          <button
            className="secondary lg:hidden"
            aria-label="Workspace navigation"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            <Menu size={18} />
          </button>
        )}
        <Link className="flex items-center gap-2 font-semibold lg:w-48" to="/dashboard">
          <Activity className="text-emerald-300" />
          PulseOps
        </Link>
        <select
          aria-label="Workspace switcher"
          value={workspaceId ?? ''}
          onChange={(e) => handleWorkspaceSwitch(e.target.value)}
          className="max-w-44 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none"
        >
          <option value="">All Workspaces</option>
          {workspaces.map((ws) => (
            <option key={ws.id} value={ws.id}>
              {ws.name} ({ws.currentUserRole})
            </option>
          ))}
        </select>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <Link to="/account" className="flex items-center gap-2 text-sm">
            <UserRound size={17} />
            Account
          </Link>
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
      </header>

      <div className="flex flex-col lg:flex-row">
        {current && (
          <aside
            className={
              (open ? 'block' : 'hidden') +
              ' shrink-0 border-r border-slate-800 lg:block lg:min-h-screen lg:w-56'
            }
          >
            {nav}
          </aside>
        )}
        <main id="content" className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 lg:px-8">
          {current && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
              <Link to={base + '/overview'}>{current.name}</Link>
              {projectId && (
                <>
                  <span>/</span>
                  <select
                    aria-label="Current project"
                    className="rounded border border-slate-700 bg-slate-900 p-2"
                    value={projectId}
                    onChange={(e) => navigate(base + '/projects/' + e.target.value + location.hash)}
                  >
                    {projects.data?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
