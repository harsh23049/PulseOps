import { lazy, Suspense, Component, type ReactNode } from 'react';
import { Landing } from '../modules/Landing';

import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../modules/auth/components/ProtectedRoute';
import { PublicOnlyRoute } from '../modules/auth/components/PublicOnlyRoute';

const KnowledgePage = lazy(() =>
  import('../modules/knowledge-base/KnowledgePage').then((m) => ({ default: m.KnowledgePage })),
);
const IncidentsPage = lazy(() =>
  import('../modules/incidents/IncidentsPage').then((m) => ({ default: m.IncidentsPage })),
);
const LoginPage = lazy(() =>
  import('../modules/auth/pages/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const OAuthCallbackPage = lazy(() =>
  import('../modules/auth/pages/OAuthCallbackPage').then((m) => ({ default: m.OAuthCallbackPage })),
);
const RegisterPage = lazy(() =>
  import('../modules/auth/pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const DashboardPage = lazy(() =>
  import('../modules/dashboard/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const ProjectDetailPage = lazy(() =>
  import('../modules/projects/pages/ProjectDetailPage').then((m) => ({
    default: m.ProjectDetailPage,
  })),
);
const WorkspaceProjectsPage = lazy(() =>
  import('../modules/projects/pages/WorkspaceProjectsPage').then((m) => ({
    default: m.WorkspaceProjectsPage,
  })),
);
const WorkspaceMembersPage = lazy(() =>
  import('../modules/workspaces/pages/WorkspaceMembersPage').then((m) => ({
    default: m.WorkspaceMembersPage,
  })),
);
const WorkspaceSettingsPage = lazy(() =>
  import('../modules/workspaces/pages/WorkspaceSettingsPage').then((m) => ({
    default: m.WorkspaceSettingsPage,
  })),
);
const Overview = lazy(() => import('../modules/Overview'));
const Account = lazy(() => import('../modules/Account'));
class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="panel m-8" role="alert">
        <h1>Unable to display this page</h1>
        <button className="secondary" onClick={() => location.reload()}>
          Reload page
        </button>
      </main>
    ) : (
      this.props.children
    );
  }
}
export function AppRoutes() {
  return (
    <Boundary>
      <Suspense
        fallback={
          <div aria-live="polite" className="panel m-8 animate-pulse">
            Loading page…
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/forgot" element={<Account />} />
          <Route path="/reset" element={<Account />} />
          <Route path="/auth/callback" element={<OAuthCallbackPage />} />

          <Route element={<PublicOnlyRoute />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route path="/account" element={<Account />} />
            <Route path="/verify" element={<Account />} />
            <Route path="/workspaces/:workspaceId/overview" element={<Overview />} />
            <Route
              path="/workspaces/:workspaceId/incidents/:incidentId?"
              element={<IncidentsPage />}
            />
            <Route path="/workspaces/:workspaceId/knowledge" element={<KnowledgePage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/workspaces/:workspaceId/projects" element={<WorkspaceProjectsPage />} />
            <Route
              path="/workspaces/:workspaceId/projects/:projectId"
              element={<ProjectDetailPage />}
            />
            <Route path="/workspaces/:workspaceId/members" element={<WorkspaceMembersPage />} />
            <Route path="/workspaces/:workspaceId/settings" element={<WorkspaceSettingsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
    </Boundary>
  );
}
