import { KnowledgePage } from '../modules/knowledge-base/KnowledgePage';
import { IncidentsPage } from '../modules/incidents/IncidentsPage';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../modules/auth/components/ProtectedRoute';
import { PublicOnlyRoute } from '../modules/auth/components/PublicOnlyRoute';
import { LoginPage } from '../modules/auth/pages/LoginPage';
import { OAuthCallbackPage } from '../modules/auth/pages/OAuthCallbackPage';
import { RegisterPage } from '../modules/auth/pages/RegisterPage';
import { DashboardPage } from '../modules/dashboard/pages/DashboardPage';
import { ProjectDetailPage } from '../modules/projects/pages/ProjectDetailPage';
import { WorkspaceProjectsPage } from '../modules/projects/pages/WorkspaceProjectsPage';
import { WorkspaceMembersPage } from '../modules/workspaces/pages/WorkspaceMembersPage';
import { WorkspaceSettingsPage } from '../modules/workspaces/pages/WorkspaceSettingsPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/auth/callback" element={<OAuthCallbackPage />} />

      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route path="/workspaces/:workspaceId/incidents/:incidentId?" element={<IncidentsPage />} />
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

      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
