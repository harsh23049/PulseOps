import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../modules/auth/components/ProtectedRoute';
import { PublicOnlyRoute } from '../modules/auth/components/PublicOnlyRoute';
import { LoginPage } from '../modules/auth/pages/LoginPage';
import { OAuthCallbackPage } from '../modules/auth/pages/OAuthCallbackPage';
import { RegisterPage } from '../modules/auth/pages/RegisterPage';
import { DashboardPage } from '../modules/dashboard/pages/DashboardPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/auth/callback" element={<OAuthCallbackPage />} />

      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<DashboardPage />} />
      </Route>

      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
