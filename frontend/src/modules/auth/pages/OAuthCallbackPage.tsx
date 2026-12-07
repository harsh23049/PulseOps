import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function OAuthCallbackPage() {
  const { isAuthenticated, isInitializing, refreshSession } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isInitializing) {
      return;
    }

    if (isAuthenticated) {
      navigate('/dashboard', { replace: true });
      return;
    }

    let cancelled = false;
    void refreshSession().then((ok) => {
      if (cancelled) return;
      if (ok) {
        navigate('/dashboard', { replace: true });
      } else {
        navigate('/login?oauth_error=OAUTH_FAILED', { replace: true });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isInitializing, navigate, refreshSession]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
      <div className="flex items-center gap-3 text-sm">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
        <span>Completing Google sign-in...</span>
      </div>
    </div>
  );
}
